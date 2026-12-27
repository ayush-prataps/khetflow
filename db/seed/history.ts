import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { addDays } from '@shared/days.ts';
import { FIELD_NAMES } from '@shared/field-names.ts';
import { seasonOf } from '@shared/job.ts';
import { today } from '../../server/clock.ts';
import { config } from '../../server/config.ts';
import { db } from '../../server/db.ts';
import { booked } from '../../server/messaging/hindi.ts';
import { saveFile } from '../../server/rules/files.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import { hashPassword } from '../../server/rules/passwords.ts';
import { FIRST_NAMES, meterAtStart, OTHER_LAST_NAMES, STORY_FARMERS } from './people.ts';

const ALL_FARMERS = 10_000;
/** Four jobs a day for each tractor and harvester make 20,000 jobs, three to four years of work. */
const WORKING_DAYS = 500;
const JOBS_A_DAY = 4;
/** Sowing, harvest and the weeks around them. */
const BUSY_MONTHS = [3, 4, 6, 7, 10, 11, 12];
/** The story of this season begins two months ago. The past ends before it. */
const LAST_DAY_AGO = 75;
const MESSAGES_AT_ONCE = 4000;
/** One farmer in this many has paid nothing for the last season, and as many have paid a half. */
const ONE_IN = 90;

/**
 * Real amounts of data under the demo story: the seasons before this one, all worked, signed and
 * paid. Written straight into the tables in one go, because 20,000 bookings through the app's own
 * rules would take an hour. The database still checks every row, except the drive time, which is
 * right by plan: each machine stays in one village all day, with half an hour between two jobs.
 */
export async function addPastSeasons(manager: CurrentUser) {
  const pin = await hashPassword(config.seedPin);
  const file = (kind: 'FIELD_PHOTO' | 'SIGNATURE', name: string) =>
    saveFile(manager, kind, readFileSync(new URL(name, import.meta.url)));
  const [photo, signature] = [
    await file('FIELD_PHOTO', './field-1.jpg'),
    await file('SIGNATURE', './sign-1.png'),
  ];
  const days: { day: string; season: string; month: number }[] = [];
  for (
    let day = addDays(today(), -LAST_DAY_AGO);
    days.length < WORKING_DAYS;
    day = addDays(day, -1)
  ) {
    const month = Number(day.slice(5, 7));
    if (BUSY_MONTHS.includes(month)) days.push({ day, season: seasonOf(day), month });
  }

  /** Looks random, but the same number always gives the same answer, so every load is alike. */
  const mixed = (n: ReturnType<typeof sql>) => sql`(hashint4(${n}) & 65535)`;
  const bigha = sql`4 + ${mixed(sql`f.id * 10 + k`)} % 13`;
  /** Of the season before this one, some bills are unpaid (0) and some are half paid (1). */
  const waits = sql`${mixed(sql`farmer_id * 7`)} % ${ONE_IN}`;
  const lastSeason = days[0]!.season;
  await db.transaction().execute(async (tx) => {
    const run = (query: ReturnType<typeof sql>) => query.execute(tx);
    await run(sql`
      INSERT INTO farmers (name, phone, pin_hash, village_id)
      SELECT (${FIRST_NAMES}::text[])[1 + ${mixed(sql`n`)} % ${FIRST_NAMES.length}] || ' ' ||
             (${OTHER_LAST_NAMES}::text[])[1 + ${mixed(sql`-n`)} % ${OTHER_LAST_NAMES.length}],
        (7000200000 + n)::text, ${pin},
        (SELECT min(id) FROM villages) + n % (SELECT count(*)::int FROM villages)
      FROM generate_series(${STORY_FARMERS + 1}::int, ${ALL_FARMERS}::int) n`);
    await run(sql`
      INSERT INTO fields (farmer_id, village_id, name, area_acres, said_value, said_unit)
      SELECT f.id, f.village_id, (${FIELD_NAMES}::text[])[1 + (f.id + k) % ${FIELD_NAMES.length}],
        round((${bigha}) * d.acres_per_bigha, 2), ${bigha}, 'BIGHA'
      FROM farmers f JOIN villages v ON v.id = f.village_id JOIN districts d ON d.id = v.district_id,
        generate_series(1, 1 + f.id % 2) k
      WHERE f.id > ${STORY_FARMERS}`);

    // One row for each job of the past, with everything the tables below need.
    await run(sql`
      CREATE TEMP TABLE past ON COMMIT DROP AS
      WITH work_days AS (
        SELECT *, row_number() OVER (ORDER BY day) AS nth
        FROM jsonb_to_recordset(${JSON.stringify(days)}::jsonb) AS x(day date, season text, month int)
      ), engines AS (
        SELECT id, type, row_number() OVER (PARTITION BY type ORDER BY id) AS nth,
          row_number() OVER (ORDER BY id) AS seat
        FROM machines WHERE type IN ('TRACTOR', 'HARVESTER')
      ), pulled AS (
        SELECT id, type, row_number() OVER (PARTITION BY type ORDER BY id) AS nth
        FROM machines WHERE type IN ('SEED_DRILL', 'STRAW_REAPER')
      ), drivers AS (
        SELECT id, pay_per_hour_paise, row_number() OVER (ORDER BY id) AS seat
        FROM users WHERE role = 'OPERATOR'
      ), plan AS (
        SELECT d.day, d.season, e.id AS engine_id, p.id AS pulled_id, o.id AS operator_id,
          o.pay_per_hour_paise,
          CASE WHEN e.type = 'HARVESTER' THEN 'HARVESTER' ELSE coalesce(p.type, 'ROTAVATOR') END AS code,
          (d.nth * 7 + e.seat * 3) % (SELECT count(*) FROM villages) + (SELECT min(id) FROM villages)
            AS village_id,
          (d.day + time '06:00' + slot * interval '150 minutes') AT TIME ZONE 'Asia/Kolkata' AS starts_at
        FROM work_days d CROSS JOIN engines e JOIN drivers o ON o.seat = e.seat
        CROSS JOIN generate_series(0, ${JOBS_A_DAY - 1}::int) slot
        LEFT JOIN pulled p ON e.type = 'TRACTOR' AND p.nth = e.nth
          AND p.type = CASE WHEN d.month IN (10, 11, 12) THEN 'SEED_DRILL'
                            WHEN d.month IN (3, 4) THEN 'STRAW_REAPER' END
      ), places AS (
        SELECT x.id AS field_id, x.farmer_id, x.village_id, x.area_acres, f.phone,
          row_number() OVER (PARTITION BY x.village_id ORDER BY x.id) - 1 AS nth,
          count(*) OVER (PARTITION BY x.village_id) AS total
        FROM fields x JOIN farmers f ON f.id = x.farmer_id
        WHERE x.farmer_id > ${STORY_FARMERS} AND x.area_acres BETWEEN 1 AND 2.2
      ), turns AS (
        SELECT *, row_number() OVER (ORDER BY starts_at, engine_id) AS n,
          row_number() OVER (PARTITION BY village_id ORDER BY starts_at, engine_id) - 1 AS turn
        FROM plan
      ), work AS (
        SELECT t.*, x.field_id, x.farmer_id, x.phone, x.area_acres AS booked_acres, r.id AS rental_type_id,
          r.unit, r.rate_paise, round(x.area_acres * 0.95, 1) AS acres,
          greatest(0.5, round(x.area_acres * CASE r.unit WHEN 'HOUR' THEN 0.85 ELSE 0.57 END, 1)) AS hours
        FROM turns t JOIN places x ON x.village_id = t.village_id AND x.nth = t.turn % x.total
        JOIN rental_types r ON r.code = t.code
      )
      SELECT w.*, w.starts_at - interval '2 days' + n % 9 * interval '1 hour' AS asked_at,
        w.starts_at + interval '5 minutes' + w.hours * interval '1 hour' AS finished_at,
        CASE w.unit WHEN 'HOUR' THEN w.hours ELSE w.acres END AS quantity,
        -- Every engine arrives at this season with the reading the story starts from.
        m.reading - coalesce(sum(w.hours) OVER (PARTITION BY w.engine_id ORDER BY w.starts_at
          ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING), 0) AS meter_end
      FROM work w JOIN (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(
          Array.from({ length: 40 }, (_, id) => ({ id, reading: meterAtStart(id) })),
        )}::jsonb) AS x(id int, reading numeric)
      ) m ON m.id = w.engine_id`);

    await run(sql`
      INSERT INTO requests (id, source, phone, received_at, status, handled_by, handled_at)
      OVERRIDING SYSTEM VALUE
      SELECT n, CASE n % 4 WHEN 0 THEN 'MISSED_CALL' WHEN 1 THEN 'WALK_IN' ELSE 'CALL' END, phone,
        asked_at, 'BOOKED', ${manager.id}, asked_at + interval '20 minutes'
      FROM past ORDER BY n`);
    await run(sql`
      INSERT INTO bookings (id, request_id, farmer_id, rental_type_id, field_id, crop, acres, wanted_from,
        wanted_to, asked_at, unit, rate_paise, status, created_by, created_at)
      OVERRIDING SYSTEM VALUE
      SELECT n, n, farmer_id, rental_type_id, field_id,
        CASE WHEN season LIKE 'Rabi%' THEN 'WHEAT' ELSE 'SOYBEAN' END, booked_acres, day, day, asked_at,
        unit, rate_paise, 'DONE', ${manager.id}, asked_at + interval '20 minutes'
      FROM past ORDER BY n`);
    await run(sql`
      INSERT INTO jobs (id, booking_id, planned_start, planned_end, status, created_by, created_at,
        started_at, finished_at, meter_start, meter_end, area_acres, stuck_hours, photo_file_id,
        pay_per_hour_paise)
      OVERRIDING SYSTEM VALUE
      SELECT n, n, starts_at, starts_at + interval '2 hours', 'DONE', ${manager.id},
        asked_at + interval '20 minutes', starts_at + interval '5 minutes', finished_at,
        meter_end - hours, meter_end, acres, 0, ${photo.id}, pay_per_hour_paise
      FROM past ORDER BY n`);
    await run(sql`ALTER TABLE calendar_blocks DISABLE TRIGGER enough_drive_time`);
    await run(sql`
      INSERT INTO calendar_blocks (machine_id, operator_id, reason, job_id, starts_at, ends_at)
      SELECT who.machine_id, who.operator_id, 'JOB', n, starts_at, starts_at + interval '2 hours'
      FROM past, LATERAL (VALUES (engine_id, NULL::int), (pulled_id, NULL), (NULL, operator_id))
        AS who(machine_id, operator_id)
      WHERE num_nonnulls(who.machine_id, who.operator_id) = 1 ORDER BY n`);
    await run(sql`ALTER TABLE calendar_blocks ENABLE TRIGGER enough_drive_time`);
    await run(sql`
      INSERT INTO job_confirmations (job_id, answer, signer_name, signature_file_id, shown_hours,
        shown_stuck_hours, shown_acres, shown_amount_paise, answered_at)
      SELECT n, 'AGREED', f.name, ${signature.id}, hours, 0, acres, round(quantity * rate_paise),
        finished_at
      FROM past JOIN farmers f ON f.id = farmer_id`);
    await run(sql`
      INSERT INTO bills (farmer_id, season, created_at)
      SELECT farmer_id, season, min(finished_at) FROM past GROUP BY 1, 2 ORDER BY 3`);
    await run(sql`
      INSERT INTO khata_entries (bill_id, job_id, quantity, unit, rate_paise, amount_paise, created_at, kind)
      SELECT b.id, n, quantity, unit, rate_paise, round(quantity * rate_paise), finished_at, 'JOB'
      FROM past p JOIN bills b USING (farmer_id, season) ORDER BY n`);
    await run(sql`
      INSERT INTO payments (farmer_id, amount_paise, method, upi_ref, received_by, received_at, entry_id)
      SELECT farmer_id,
        CASE WHEN ${waits} = 1 AND season = ${lastSeason}
          THEN greatest(1, round(sum(quantity * rate_paise) / 20000)) * 10000
          ELSE sum(round(quantity * rate_paise)) END,
        CASE WHEN min(n) % 5 < 2 THEN 'UPI' ELSE 'CASH' END,
        CASE WHEN min(n) % 5 < 2 THEN (400000000000 + min(n) * 482711 * 7919 % 99999999977)::text END,
        ${manager.id}, max(finished_at) + (1 + min(n) % 6) * interval '1 day', gen_random_uuid()
      FROM past GROUP BY farmer_id, season
      HAVING NOT (${waits} = 0 AND season = ${lastSeason}) ORDER BY max(finished_at)`);
    // Some named the day their crop is sold. The others are reminded every week by the app's own rule.
    await run(sql`
      UPDATE bills SET
        promised_on = CASE WHEN farmer_id % 3 = 0 THEN ${today()}::date + 2 + farmer_id % 24 END,
        reminded_at = ${today()}::date - 45 - farmer_id % 7 + time '09:00'
      WHERE season = ${lastSeason} AND ${waits} < 2`);
    for (const table of ['requests', 'bookings', 'jobs'])
      await run(sql`
        SELECT setval(pg_get_serial_sequence(${table}, 'id'), (SELECT max(id) FROM ${sql.table(table)}))`);

    // The mechanic's records come last, with the story. Until then no machine counts as overdue.
    await run(sql`UPDATE machines SET service_every_hours = NULL`);

    // The same words the app sends today.
    const { rows } = await sql<{
      id: number;
      token: number;
      code: string;
      farmer_id: number;
      farmer: string;
      phone: string;
      name: string;
      acres: number;
      village: string;
      starts_at: Date;
      created_at: Date;
    }>`
      SELECT b.id, b.token_no AS token, p.code, p.farmer_id, f.name AS farmer, f.phone, x.name, b.acres,
        v.name AS village, p.starts_at, b.created_at
      FROM past p JOIN bookings b ON b.id = p.n JOIN farmers f ON f.id = p.farmer_id
      JOIN fields x ON x.id = p.field_id JOIN villages v ON v.id = x.village_id ORDER BY p.n`.execute(
      tx,
    );
    for (let i = 0; i < rows.length; i += MESSAGES_AT_ONCE)
      await tx
        .insertInto('messages')
        .values(
          rows.slice(i, i + MESSAGES_AT_ONCE).map((row) => ({
            to_phone: row.phone,
            farmer_id: row.farmer_id,
            request_id: row.id,
            booking_id: row.id,
            kind: 'BOOKED',
            body: booked({ ...row, start: row.starts_at, field: row }),
            status: 'SENT',
            created_at: row.created_at,
            sent_at: row.created_at,
          })),
        )
        .execute();
  });
  // So the database knows the new amounts and picks the quick way from the start.
  await sql`ANALYZE`.execute(db);
}
