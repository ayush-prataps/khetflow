import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { toAcres, type AreaUnit } from '@shared/area.ts';
import { FIELD_NAMES } from '@shared/field-names.ts';
import { DRIVEN, type Crop, type MachineType, type Source } from '@shared/labels.ts';
import { atHour } from '@shared/days.ts';
import { now } from '../../server/clock.ts';
import { config } from '../../server/config.ts';
import { db } from '../../server/db.ts';
import { createBookings } from '../../server/rules/bookings.ts';
import { closeAndMove } from '../../server/rules/calendar.ts';
import { saveFile } from '../../server/rules/files.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import { hashPassword } from '../../server/rules/passwords.ts';
import { asIfAt, bookLastDays, finishPastJobs, workTheSeason } from './finished.ts';
import { addLoansAndSubsidy, addPayments } from './money.ts';
import { addPastSeasons } from './history.ts';
import { FIRST_NAMES, LAST_NAMES, STAFF, STORY_FARMERS } from './people.ts';
import { DISTRICTS, VILLAGES } from './places.ts';
import { addToolRentals, addUpkeep } from './store.ts';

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
  if (!/^\d{4}$/.test(config.seedPin))
    throw new Error('Set SEED_PIN in .env first: 4 digits. See .env.example.');
  const { manager, owner } = await addStaff();
  await addFleetAndRentals();
  await addVillages();
  await addFarmers();
  await addGroups();
  await addPastSeasons(manager);
  await workTheSeason(manager, owner);
  await bookLastDays(manager);
  await addBookings(manager);
  await addOpenRequests(manager);
  await sendOperatorHome(manager);
  await finishPastJobs();
  await addToolRentals(manager);
  await addUpkeep(manager);
  await addPayments(manager);
  await addLoansAndSubsidy(owner);
  const { farmers, jobs } = await db
    .selectNoFrom((eb) => [
      eb.selectFrom('farmers').select(eb.fn.countAll<number>().as('n')).as('farmers'),
      eb.selectFrom('jobs').select(eb.fn.countAll<number>().as('n')).as('jobs'),
    ])
    .executeTakeFirstOrThrow();
  console.log(`Demo data is ready: ${farmers} farmers, ${jobs} jobs.`);
}

async function addStaff() {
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
  const first = (role: string) => saved.find((user) => user.role === role) as CurrentUser;
  return { manager: first('MANAGER'), owner: first('OWNER') };
}

export async function addFleetAndRentals() {
  const fleet = [
    {
      type: 'TRACTOR',
      prefix: 'TR',
      total: 8,
      names: [
        ...['Mahindra 575 DI', 'Swaraj 744 FE', 'Sonalika DI 745', 'John Deere 5050 D'],
        ...['New Holland 3630', 'Massey Ferguson 241', 'Eicher 380', 'Kubota MU4501'],
      ],
    },
    {
      type: 'SEED_DRILL',
      prefix: 'SD',
      total: 5,
      names: [
        ...['National drill, 9 rows', 'Khedut drill, 11 rows', 'Landforce drill, 9 rows'],
        ...['Fieldking drill, 11 rows', 'National drill, 11 rows'],
      ],
    },
    {
      type: 'HARVESTER',
      prefix: 'HV',
      total: 2,
      names: ['Kartar 4000 (old)', 'Preet 987 (new)'],
    },
    { type: 'STRAW_REAPER', prefix: 'SR', total: 2, names: ['Dasmesh reaper', 'Landforce reaper'] },
  ];
  await db
    .insertInto('machines')
    .values(
      fleet.flatMap(({ type, prefix, total, names }) =>
        Array.from({ length: total }, (_, i) => ({
          type,
          code: `${prefix}-${i + 1}`,
          name: names[i % names.length]!,
          service_every_hours: DRIVEN.includes(type as MachineType) ? 250 : null,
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
  const small = [
    { code: 'SPRAYER', prefix: 'BS', total: 25 },
    { code: 'WATER_PUMP', prefix: 'WP', total: 10 },
  ];
  await db
    .insertInto('tools')
    .values(
      small.flatMap(({ code, prefix, total }) =>
        Array.from({ length: total }, (_, i) => ({
          tag: `${prefix}-${String(i + 1).padStart(2, '0')}`,
          rental_type_id: types.find((type) => type.code === code)!.id,
        })),
      ),
    )
    .execute();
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
  const pin_hash = await hashPassword(config.seedPin);
  const people = Array.from({ length: STORY_FARMERS }, (_, i) => {
    // The first farmer is Ramesh Patidar of Sanwer, whom the demo follows.
    const [first, last] =
      i === 0 ? [FIRST_NAMES[0]!, LAST_NAMES[0]!] : [pick(FIRST_NAMES), pick(LAST_NAMES)];
    // Now and then a family shares the previous farmer's phone.
    const shared = i % 60 === 59;
    return {
      name: `${first} ${last}`,
      phone: String(7000200001 + (shared ? i - 1 : i)),
      // Two people on one phone cannot have the same PIN.
      pin_hash: shared ? null : pin_hash,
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

/** Bookings of the last five days, made through the same rules the app uses, at the time of the call. */
async function addBookings(manager: CurrentUser) {
  const rentals = await db.selectFrom('rental_types').select(['id', 'code']).execute();
  const farmers = await db
    .selectFrom('farmers as f')
    .innerJoin('fields as x', 'x.farmer_id', 'f.id')
    .select(['f.id', 'f.phone', 'x.id as field_id'])
    .where('f.group_id', 'is', null)
    .where('f.id', '>', 1)
    .where('f.id', '<=', 250)
    .orderBy('x.id')
    .execute();
  const lines: { code: string; total: number; crop: Crop; from: [number, number] }[] = [
    { code: 'SEED_DRILL', total: 18, crop: 'WHEAT', from: [0, 3] },
    { code: 'ROTAVATOR', total: 14, crop: 'WHEAT', from: [0, 4] },
    // Maize is cut in December, wheat only in March.
    { code: 'HARVESTER', total: 9, crop: 'OTHER', from: [0, 2] },
    { code: 'HARVESTER', total: 5, crop: 'WHEAT', from: [76, 90] },
  ];
  const orders = lines
    .flatMap((line) => Array.from({ length: line.total }, () => ({ ...line, askedAt: callTime() })))
    .sort((a, b) => a.askedAt.getTime() - b.askedAt.getTime());
  for (const [i, order] of orders.entries()) {
    const farmer = farmers[i * 4]!;
    const day = dayFromNow(between(...order.from));
    const request = await db
      .insertInto('requests')
      .values({
        source: pick<Source>([
          'CALL',
          'CALL',
          'MISSED_CALL',
          'VOICE_NOTE',
          'WALK_IN',
          'FARMER_PAGE',
        ]),
        phone: farmer.phone,
        received_at: order.askedAt,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await asIfAt(order.askedAt, () =>
      createBookings(manager, {
        requestId: request.id,
        source: 'CALL',
        rentalTypeId: rentals.find((type) => type.code === order.code)!.id,
        crop: order.crop,
        day,
        families: [{ farmerId: farmer.id, fieldId: farmer.field_id }],
      }),
    );
  }
  // Show these as handled shortly after each call, not all at this moment.
  await sql`UPDATE requests SET handled_at = received_at + interval '20 minutes' WHERE status = 'BOOKED'`.execute(
    db,
  );
  await sql`UPDATE bookings SET created_at = asked_at + interval '20 minutes'`.execute(db);
  await sql`UPDATE messages m SET created_at = b.created_at, sent_at = b.created_at
    FROM bookings b WHERE b.id = m.booking_id`.execute(db);
}

/** One operator has gone home to sow his own field, so his jobs moved this morning. */
async function sendOperatorHome(manager: CurrentUser) {
  const operator = await db
    .selectFrom('users')
    .select('id')
    .where('name', '=', 'Lokesh Panwar')
    .executeTakeFirstOrThrow();
  await closeAndMove(
    manager,
    { kind: 'LEAVE', operatorId: operator.id, from: dayFromNow(0), to: dayFromNow(2) },
    atHour(dayFromNow(0), 4),
  );
}

/** How they reached us, how many minutes ago, and what the office wrote down. */
const MORE_CALLS: [Source, number, string?][] = [
  ['CALL', 182, 'Rotavator for 8 bigha before the wheat goes in, by Tuesday'],
  ['MISSED_CALL', 171],
  ['CALL', 164, 'Harvester for maize, about 5 bigha. Asked for the rate per acre'],
  ['WALK_IN', 149, 'Sprayer for 2 days, insects in the gram crop'],
  ['CALL', 141, 'Got our number from a neighbour in Hatod. Needs a seed drill'],
  ['MISSED_CALL', 126],
  ['CALL', 118, 'Straw reaper after the harvest. The field is behind the school'],
  ['CALL', 104, 'Pump for one night, the canal water comes on Monday'],
  ['MISSED_CALL', 88],
  ['WALK_IN', 81, 'New farmer, 2 fields near the highway. Rotavator, then seed drill'],
  ['CALL', 73, 'Wants to move the booking from Monday to Wednesday'],
  ['CALL', 57, 'Sarpanch: 12 families want the harvester in the same week'],
  ['MISSED_CALL', 44],
  ['CALL', 36, 'Seed drill for 6 bigha, the seed is ready at home'],
  ['MISSED_CALL', 29],
  ['CALL', 17, 'Asks if the tractor can come after 4, the field is wet until then'],
  ['MISSED_CALL', 11],
];
/** Calls that ended without a booking, and why. */
const CLOSED_CALLS: [Source, string | null, string][] = [
  ['CALL', 'Asked for the harvester rate', 'Only wanted the price'],
  ['MISSED_CALL', null, 'Called back 3 times, no answer'],
  ['MISSED_CALL', null, 'Wrong number'],
  ['CALL', 'Rotavator for 4 bigha', 'Took a tractor from a neighbour'],
  ['WALK_IN', 'Wanted a pump for a month', 'We only give tools for a few days'],
  ['CALL', 'Wants a loan for a tractor', 'Not something we do. Sent to the bank'],
  ['MISSED_CALL', null, 'Already booked by a brother, same field'],
  ['CALL', 'Seed drill for next week', 'Will call again when the seed has come'],
  ['CALL', 'Asked for a trolley', 'We do not have one'],
  ['MISSED_CALL', null, 'Only wanted to know when the operator comes. Told on the phone'],
  ['CALL', 'Harvester near Bhopal', 'Too far from us'],
  ['WALK_IN', 'Asked for the bill on paper', 'Printed and given'],
];

/** Calls still waiting for someone to pick up, and some that were closed. */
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
    .where('id', '<=', STORY_FARMERS)
    .orderBy('id')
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
      ...MORE_CALLS.map(([source, ago, note], i) => ({
        source,
        // Every fifth caller is new to us.
        phone: i % 5 === 4 ? `70009900${60 + i}` : known(20 + i),
        received_at: minutesAgo(ago),
        note: note ?? null,
        taken_by: source === 'MISSED_CALL' ? null : manager.id,
      })),
    ])
    .execute();
  await db
    .insertInto('requests')
    .values(
      CLOSED_CALLS.map(([source, note, reason], i) => {
        const at = callTime();
        return {
          source,
          phone: i % 3 === 2 ? `70009901${10 + i}` : known(60 + i),
          received_at: at,
          note,
          status: 'CLOSED',
          closed_reason: reason,
          taken_by: source === 'MISSED_CALL' ? null : manager.id,
          handled_by: manager.id,
          handled_at: new Date(Math.min(+at + (15 + i * 3) * 60_000, +now())),
        };
      }),
    )
    .execute();
}
