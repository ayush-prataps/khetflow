import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { toAcres, type AreaUnit } from '@shared/area.ts';
import { FIELD_NAMES } from '@shared/field-names.ts';
import type { Crop, MachineType, Source } from '@shared/labels.ts';
import { atHour } from '@shared/plan.ts';
import { now } from '../../server/clock.ts';
import { config } from '../../server/config.ts';
import { db } from '../../server/db.ts';
import { createBookings } from '../../server/rules/bookings.ts';
import { planAsOf } from '../../server/rules/plan.ts';
import { saveFile } from '../../server/rules/files.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import { hashPassword } from '../../server/rules/passwords.ts';
import { bookLastDays, finishPastJobs } from './finished.ts';
import { FIRST_NAMES, LAST_NAMES, STAFF } from './people.ts';
import { DISTRICTS, VILLAGES } from './places.ts';

const FARMERS = 1200;
/** The first callers already have a time. The rest wait, so there is something to plan. */
const PLANNED_ALREADY = 18;

// The same numbers every time, so the demo is repeatable.
let state = 20261226;
function random() {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
}
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const pick = <T>(list: readonly T[]) => list[between(0, list.length - 1)]!;

const minutesAgo = (minutes: number) => new Date(now().getTime() - minutes * 60_000);
/** A time in the last five days when people really phone: between 7 am and 9 pm. */
function callTime() {
  for (;;) {
    const at = minutesAgo(between(40, 5 * 24 * 60));
    const hour = Number(at.toLocaleString('en-GB', { hour: '2-digit', timeZone: 'Asia/Kolkata' }));
    if (hour >= 7 && hour < 21) return at;
  }
}
const dayFromNow = (days: number) =>
  new Date(now().getTime() + days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });

export async function seed() {
  if (!config.seedPassword)
    throw new Error('Set SEED_PASSWORD in .env first. Copy .env.example to start.');
  const manager = await addStaff();
  await addFleetAndRentals();
  await addVillages();
  await addFarmers();
  await addGroups();
  await bookLastDays(manager);
  await addBookings(manager);
  await addOpenRequests(manager);
  await sendOperatorHome(manager);
  await finishPastJobs();
  console.log(`Demo data is ready: ${FARMERS} farmers in ${VILLAGES.length} villages.`);
}

async function addStaff(): Promise<CurrentUser> {
  const rows = await Promise.all(
    STAFF.map(async (person) => ({
      ...person,
      password_hash: await hashPassword(config.seedPassword),
    })),
  );
  const saved = await db
    .insertInto('users')
    .values(rows)
    .returning(['id', 'name', 'role'])
    .execute();
  return saved.find((user) => user.role === 'MANAGER') as CurrentUser;
}

export async function addFleetAndRentals() {
  const fleet = [
    {
      type: 'TRACTOR',
      prefix: 'TR',
      total: 8,
      names: ['Mahindra 575', 'Swaraj 744', 'Sonalika 745', 'John Deere 5050'],
    },
    {
      type: 'SEED_DRILL',
      prefix: 'SD',
      total: 5,
      names: ['Seed drill, 9 rows', 'Seed drill, 11 rows'],
    },
    {
      type: 'HARVESTER',
      prefix: 'HV',
      total: 2,
      names: ['Combine harvester (old)', 'Combine harvester (new)'],
    },
    { type: 'STRAW_REAPER', prefix: 'SR', total: 2, names: ['Straw reaper'] },
  ];
  await db
    .insertInto('machines')
    .values(
      fleet.flatMap(({ type, prefix, total, names }) =>
        Array.from({ length: total }, (_, i) => ({
          type,
          code: `${prefix}-${i + 1}`,
          name: names[i % names.length]!,
        })),
      ),
    )
    .execute();
  await db
    .insertInto('rental_types')
    .values([
      {
        code: 'ROTAVATOR',
        name: 'Tractor + Rotavator',
        unit: 'HOUR',
        rate_paise: 100000,
        minutes_per_acre: 60,
        sort_order: 1,
      },
      {
        code: 'SEED_DRILL',
        name: 'Seed Drill',
        unit: 'ACRE',
        rate_paise: 90000,
        minutes_per_acre: 40,
        sort_order: 2,
      },
      {
        code: 'HARVESTER',
        name: 'Combine Harvester',
        unit: 'ACRE',
        rate_paise: 200000,
        minutes_per_acre: 30,
        sort_order: 3,
      },
      {
        code: 'STRAW_REAPER',
        name: 'Straw Reaper',
        unit: 'ACRE',
        rate_paise: 120000,
        minutes_per_acre: 30,
        sort_order: 4,
      },
      {
        code: 'SPRAYER',
        name: 'Battery Sprayer',
        unit: 'DAY',
        rate_paise: 30000,
        sort_order: 5,
      },
      {
        code: 'WATER_PUMP',
        name: 'Water Pump',
        unit: 'DAY',
        rate_paise: 30000,
        sort_order: 6,
      },
    ])
    .execute();
  const needs: Record<string, MachineType[]> = {
    ROTAVATOR: ['TRACTOR'],
    SEED_DRILL: ['SEED_DRILL', 'TRACTOR'],
    HARVESTER: ['HARVESTER'],
    STRAW_REAPER: ['STRAW_REAPER', 'TRACTOR'],
  };
  const types = await db.selectFrom('rental_types').select(['id', 'code']).execute();
  await db
    .insertInto('rental_type_machines')
    .values(
      types.flatMap(({ id, code }) =>
        (needs[code] ?? []).map((machine_type) => ({ rental_type_id: id, machine_type })),
      ),
    )
    .execute();
}

async function addVillages() {
  const districts = await db
    .insertInto('districts')
    .values(DISTRICTS.map((d) => ({ name: d.name, acres_per_bigha: d.acresPerBigha })))
    .returning(['id', 'name'])
    .execute();
  await db
    .insertInto('villages')
    .values(
      VILLAGES.map(([district, name, lat, lng]) => ({
        district_id: districts.find((d) => d.name === district)!.id,
        name,
        lat,
        lng,
      })),
    )
    .execute();
}

async function addFarmers() {
  const villages = await db
    .selectFrom('villages as v')
    .innerJoin('districts as d', 'd.id', 'v.district_id')
    .select(['v.id', 'd.acres_per_bigha'])
    .orderBy('v.id')
    .execute();
  const people = Array.from({ length: FARMERS }, (_, i) => {
    // The first farmer is Ramesh Patidar of Sanwer, whom the demo follows.
    const [first, last] =
      i === 0 ? [FIRST_NAMES[0]!, LAST_NAMES[0]!] : [pick(FIRST_NAMES), pick(LAST_NAMES)];
    // Now and then a family shares the previous farmer's phone.
    const number = 7000200001 + (i % 60 === 59 ? i - 1 : i);
    return {
      name: `${first} ${last}`,
      phone: String(number),
      village_id: villages[i % villages.length]!.id,
    };
  });
  const farmers = await db
    .insertInto('farmers')
    .values(people)
    .onConflict((conflict) => conflict.columns(['phone', 'name']).doNothing())
    .returning(['id', 'village_id'])
    .execute();

  const fields = farmers.flatMap((farmer, i) => {
    const bigha = villages.find((village) => village.id === farmer.village_id)!.acres_per_bigha;
    const total = i === 0 ? 1 : pick([1, 1, 2, 2, 3]);
    return Array.from({ length: total }, (_, n) => {
      const unit: AreaUnit = i === 0 || random() < 0.8 ? 'BIGHA' : 'ACRE';
      const size = i === 0 ? 12 : unit === 'BIGHA' ? between(4, 24) : between(2, 14) / 2;
      return {
        farmer_id: farmer.id,
        village_id: farmer.village_id,
        name: FIELD_NAMES[(i + n) % FIELD_NAMES.length]!,
        area_acres: toAcres(size, unit, bigha),
        said_value: size,
        said_unit: unit,
      };
    });
  });
  for (let i = 0; i < fields.length; i += 1000) {
    await db
      .insertInto('fields')
      .values(fields.slice(i, i + 1000))
      .execute();
  }
}

/** Three farmer groups with agreed rates. Each is led by its sarpanch and has over twenty families. */
async function addGroups() {
  const rentals = await db.selectFrom('rental_types').select(['id', 'code']).execute();
  const agreed: Record<string, Record<string, number>> = {
    Ajnod: { SEED_DRILL: 850, HARVESTER: 1900 },
    Barotha: { SEED_DRILL: 850, ROTAVATOR: 950 },
    Tajpur: { HARVESTER: 1850 },
  };
  for (const [village, rates] of Object.entries(agreed)) {
    const { id: villageId } = await db
      .selectFrom('villages')
      .select('id')
      .where('name', '=', village)
      .executeTakeFirstOrThrow();
    const members = await db
      .selectFrom('farmers')
      .select('id')
      .where('village_id', '=', villageId)
      .orderBy('id')
      .limit(22)
      .execute();
    const group = await db
      .insertInto('farmer_groups')
      .values({
        name: `${village} Kisan Samuh`,
        village_id: villageId,
        head_farmer_id: members[0]!.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .updateTable('farmers')
      .set({ group_id: group.id })
      .where(
        'id',
        'in',
        members.map((member) => member.id),
      )
      .execute();
    await db
      .insertInto('group_rates')
      .values(
        Object.entries(rates).map(([code, rupees]) => ({
          group_id: group.id,
          rental_type_id: rentals.find((rental) => rental.code === code)!.id,
          rate_paise: rupees * 100,
        })),
      )
      .execute();
  }
}

/** Bookings of the last five days, made through the same rules the app uses. */
async function addBookings(manager: CurrentUser) {
  const rentals = await db.selectFrom('rental_types').select(['id', 'code', 'unit']).execute();
  const farmers = await db
    .selectFrom('farmers as f')
    .innerJoin('fields as x', 'x.farmer_id', 'f.id')
    .select(['f.id', 'f.phone', 'x.id as field_id'])
    .where('f.group_id', 'is', null)
    .where('f.id', '>', 1)
    .orderBy('x.id')
    .execute();
  const plan: {
    code: string;
    total: number;
    crop: Crop | null;
    from: [number, number];
    days: number;
  }[] = [
    { code: 'SEED_DRILL', total: 18, crop: 'WHEAT', from: [0, 3], days: 3 },
    { code: 'ROTAVATOR', total: 14, crop: 'WHEAT', from: [0, 4], days: 3 },
    { code: 'HARVESTER', total: 9, crop: 'WHEAT', from: [76, 90], days: 5 },
    { code: 'SPRAYER', total: 4, crop: null, from: [1, 3], days: 1 },
    { code: 'WATER_PUMP', total: 3, crop: null, from: [0, 2], days: 4 },
  ];
  const orders = plan
    .flatMap((line) => Array.from({ length: line.total }, () => ({ ...line, askedAt: callTime() })))
    .sort((a, b) => a.askedAt.getTime() - b.askedAt.getTime());
  const earlyToday = atHour(dayFromNow(0), 4);
  for (const [i, order] of orders.entries()) {
    if (i === PLANNED_ALREADY) await planAsOf(manager, { kind: 'QUEUE' }, earlyToday);
    const rental = rentals.find((type) => type.code === order.code)!;
    const farmer = farmers[(i * 37) % farmers.length]!;
    const from = between(...order.from);
    const request = await db
      .insertInto('requests')
      .values({
        source: pick<Source>(['CALL', 'CALL', 'MISSED_CALL', 'VOICE_NOTE', 'WALK_IN']),
        phone: farmer.phone,
        received_at: order.askedAt,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await createBookings(manager, {
      requestId: request.id,
      source: 'CALL',
      rentalTypeId: rental.id,
      crop: order.crop,
      wantedFrom: dayFromNow(from),
      wantedTo: dayFromNow(from + order.days),
      families: [{ farmerId: farmer.id, fieldId: rental.unit === 'DAY' ? null : farmer.field_id }],
    });
  }
  // Show these as handled shortly after each call, not all at this moment.
  await sql`UPDATE requests SET handled_at = received_at + interval '20 minutes' WHERE status = 'BOOKED'`.execute(
    db,
  );
  await sql`UPDATE bookings SET created_at = asked_at + interval '20 minutes'`.execute(db);
  await sql`UPDATE messages m SET created_at = b.created_at, sent_at = b.created_at
    FROM bookings b WHERE b.id = m.booking_id`.execute(db);
}

/** One operator has gone home to sow his own field. */
async function sendOperatorHome(manager: CurrentUser) {
  const operator = await db
    .selectFrom('users')
    .select('id')
    .where('name', '=', 'Lokesh Panwar')
    .executeTakeFirstOrThrow();
  await planAsOf(
    manager,
    { kind: 'LEAVE', operatorId: operator.id, from: dayFromNow(0), to: dayFromNow(2) },
    atHour(dayFromNow(0), 4),
  );
}

/** Calls still waiting for someone to pick up. */
async function addOpenRequests(manager: CurrentUser) {
  const audio = await saveFile(
    manager,
    'VOICE_NOTE',
    readFileSync(new URL('./voice-note.m4a', import.meta.url)),
  );
  const farmers = await db
    .selectFrom('farmers')
    .select('phone')
    .where('group_id', 'is', null)
    .where('id', '>', 1)
    .orderBy('id')
    .limit(900)
    .execute();
  const known = (i: number) => farmers[(i * 71) % farmers.length]!.phone;
  await db
    .insertInto('requests')
    .values([
      { source: 'MISSED_CALL', phone: known(3), received_at: minutesAgo(190), times_called: 3 },
      {
        source: 'VOICE_NOTE',
        phone: known(5),
        received_at: minutesAgo(155),
        note: 'Wants a seed drill for wheat, about 3 acres',
        audio_file_id: audio.id,
        taken_by: manager.id,
      },
      { source: 'MISSED_CALL', phone: '7000990017', received_at: minutesAgo(130) },
      {
        source: 'CALL',
        phone: known(8),
        received_at: minutesAgo(95),
        note: 'Will call back with the date',
        taken_by: manager.id,
      },
      { source: 'MISSED_CALL', phone: known(11), received_at: minutesAgo(62) },
      {
        source: 'WALK_IN',
        phone: '7000990042',
        received_at: minutesAgo(48),
        note: 'New farmer, needs a water pump',
        taken_by: manager.id,
      },
      { source: 'MISSED_CALL', phone: known(14), received_at: minutesAgo(21), times_called: 2 },
      { source: 'MISSED_CALL', phone: known(17), received_at: minutesAgo(6) },
    ])
    .execute();
}
