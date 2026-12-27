import { sql } from 'kysely';
import { addDays, atHour } from '@shared/days.ts';
import { DRIVEN, PROBLEMS, type MachineType, type Problem } from '@shared/labels.ts';
import { toolCharge } from '@shared/tool.ts';
import { today } from '../../server/clock.ts';
import { db } from '../../server/db.ts';
import { createBookings } from '../../server/rules/bookings.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import { giveTool, remindLate, takeBack } from '../../server/rules/tools.ts';
import {
  addPart,
  machinesView,
  partBought,
  repaired,
  reportBreakdown,
  serviced,
  setReadyOn,
} from '../../server/rules/upkeep.ts';
import { asIfAt } from './finished.ts';
import { meterAtStart, STORY_FARMERS } from './people.ts';

/** Days ago it went out, days until it is due counted from then, and how it came back, if it did. */
const RENTALS: {
  tag: string;
  out: number;
  for: number;
  back?: { ago: number; damage?: number; note?: string };
}[] = [
  // Ramesh Patidar has the first sprayer.
  { tag: 'BS-01', out: 1, for: 3 },
  // The two late ones: a cracked tank will show in the demo, and a pump whose farmer stopped answering.
  { tag: 'BS-02', out: 5, for: 2 },
  { tag: 'WP-01', out: 9, for: 2 },
  ...Array.from({ length: 13 }, (_, i) => ({
    tag: `BS-${String(i + 3).padStart(2, '0')}`,
    out: i % 3,
    for: (i % 3) + 1 + (i % 2),
  })),
  ...Array.from({ length: 8 }, (_, i) => ({
    tag: `WP-${String(i + 2).padStart(2, '0')}`,
    out: i % 3,
    for: (i % 3) + 1 + (i % 3),
  })),
  { tag: 'BS-20', out: 4, for: 2, back: { ago: 2 } },
  { tag: 'BS-21', out: 6, for: 2, back: { ago: 1, damage: 600, note: 'Broken nozzle and hose' } },
  { tag: 'BS-22', out: 3, for: 1, back: { ago: 2 } },
  { tag: 'BS-16', out: 4, for: 3 },
  { tag: 'BS-17', out: 0, for: 2 },
  { tag: 'BS-18', out: 1, for: 2 },
  { tag: 'BS-19', out: 8, for: 3, back: { ago: 5 } },
  { tag: 'BS-23', out: 9, for: 2, back: { ago: 6, damage: 350, note: 'Shoulder strap torn' } },
  { tag: 'BS-24', out: 12, for: 2, back: { ago: 9 } },
  { tag: 'BS-25', out: 7, for: 1, back: { ago: 6 } },
  { tag: 'WP-10', out: 6, for: 3, back: { ago: 3 } },
];

/** Tools out, tools back, two of them late, and a few farmers waiting for a pump. */
export async function addToolRentals(manager: CurrentUser) {
  const tools = await db.selectFrom('tools').select(['id', 'tag', 'rental_type_id']).execute();
  const farmers = await db
    .selectFrom('farmers')
    .select(['id', 'phone'])
    .where('group_id', 'is', null)
    .where('id', '<=', STORY_FARMERS)
    .orderBy('id')
    .execute();
  const inOrder = [...RENTALS.entries()].sort(([, a], [, b]) => b.out - a.out);
  for (const [i, rental] of inOrder) {
    const tool = tools.find((one) => one.tag === rental.tag)!;
    const farmer = farmers[(i * 23) % farmers.length]!;
    const out = addDays(today(), -rental.out);
    const due = addDays(out, rental.for);
    const given = await asIfAt(atHour(out, 7 + (i % 3) / 2), () =>
      giveTool(manager, {
        farmerId: farmer.id,
        toolId: tool.id,
        condition: 'GOOD',
        dueOn: due,
      }),
    );
    if (!rental.back) continue;
    const { ago, damage = 0, note } = rental.back;
    const back = addDays(today(), -ago);
    const { onBillPaise } = toolCharge({
      ratePaise: 30_000,
      depositPaise: 100_000,
      out,
      due,
      back,
      damagePaise: damage * 100,
    });
    await asIfAt(atHour(back, 11), () =>
      takeBack(manager, given.id, {
        condition: damage ? 'DAMAGED' : 'GOOD',
        damageRupees: damage,
        damageNote: note ?? null,
        shownPaise: onBillPaise,
      }),
    );
  }
  const silent = await db
    .selectFrom('tool_rentals as o')
    .innerJoin('tools as t', 't.id', 'o.tool_id')
    .select('o.id')
    .where('t.tag', '=', 'WP-01')
    .executeTakeFirstOrThrow();
  await asIfAt(atHour(addDays(today(), -1), 10), () => remindLate(manager, silent.id));

  // One pump is left and three farmers asked for one. There are enough sprayers for everyone.
  const typeOf = (tag: string) => tools.find((one) => one.tag === tag)!.rental_type_id;
  const waiting = [...Array<string>(3).fill('WP-10'), ...Array<string>(4).fill('BS-19')];
  for (const [i, tag] of waiting.entries())
    await asIfAt(atHour(addDays(today(), -1), 13 + i), () =>
      createBookings(manager, {
        source: 'CALL',
        rentalTypeId: typeOf(tag),
        day: today(),
        until: addDays(today(), 1 + (i % 3)),
        families: [{ farmerId: farmers[200 + i]!.id }],
      }),
    );
  // They asked when they came, not at the moment the demo data was loaded.
  await sql`UPDATE bookings b SET asked_at = o.out_at
    FROM tool_rentals o WHERE o.booking_id = b.id`.execute(db);
  await sql`UPDATE bookings SET asked_at = asked_at - interval '1 day'
    WHERE unit = 'DAY' AND status = 'WAITING'`.execute(db);
  // So "made today" counts only the calls of today.
  await sql`UPDATE bookings SET created_at = asked_at WHERE created_at > asked_at + interval '1 hour'`.execute(
    db,
  );
  await sql`UPDATE requests r SET received_at = b.asked_at, handled_at = b.asked_at
    FROM bookings b WHERE b.request_id = r.id AND b.unit = 'DAY'`.execute(db);
}

/** name, machine, how many to keep, price in rupees, how many are in the store */
const PARTS: [string, MachineType, number, number, number][] = [
  ['Harvester drive belt', 'HARVESTER', 2, 850, 0],
  ['Harvester cutter blade', 'HARVESTER', 20, 120, 34],
  ['Engine oil, 5 litres', 'TRACTOR', 6, 1650, 9],
  ['Oil filter', 'TRACTOR', 8, 380, 3],
  ['Diesel filter', 'TRACTOR', 8, 420, 11],
  ['Fan belt', 'TRACTOR', 4, 450, 5],
  ['Hydraulic hose', 'TRACTOR', 3, 780, 4],
  ['Seed pipe', 'SEED_DRILL', 10, 90, 16],
  ['Reaper blade', 'STRAW_REAPER', 12, 140, 8],
  ['Air filter', 'TRACTOR', 6, 640, 7],
  ['Clutch plate', 'TRACTOR', 1, 4200, 2],
  ['Battery, 12 volt', 'TRACTOR', 1, 6800, 1],
  ['Front tyre tube', 'TRACTOR', 3, 720, 2],
  ['Rotavator blade', 'TRACTOR', 40, 95, 62],
  ['Harvester engine oil, 10 litres', 'HARVESTER', 3, 3400, 4],
  ['Harvester oil filter', 'HARVESTER', 2, 690, 3],
  ['Harvester chain link', 'HARVESTER', 6, 210, 9],
  ['Drill furrow point', 'SEED_DRILL', 12, 130, 21],
  ['Drill gear', 'SEED_DRILL', 2, 560, 1],
  ['Reaper bearing', 'STRAW_REAPER', 2, 480, 4],
];
/** What a service needs. */
const SERVICE_PARTS: Partial<Record<MachineType, string[]>> = {
  TRACTOR: ['Engine oil, 5 litres', 'Oil filter', 'Diesel filter'],
  HARVESTER: ['Harvester engine oil, 10 litres', 'Harvester oil filter'],
};
const PAST_SERVICES = 7;
/** Bought this season, so it has only had its first service. */
const NEW_MACHINE = 'HV-2';

/** machine, days ago, what went wrong, what the workshop took, part used and how many */
const PAST_REPAIRS: [string, number, Problem, string, number, string?, number?][] = [
  ['TR-1', 512, 'TYRE', 'Rear tyre cut by a stone', 1850],
  ['HV-1', 431, 'BELT', 'Drive belt slipping', 0, 'Harvester drive belt', 1],
  ['TR-4', 398, 'ENGINE', 'Overheating, radiator blocked', 2400, 'Fan belt', 1],
  ['SD-2', 377, 'OTHER', 'Two seed pipes broken', 0, 'Seed pipe', 2],
  ['TR-7', 296, 'OTHER', 'Clutch worn out', 3200, 'Clutch plate', 1],
  ['SR-1', 262, 'OTHER', 'Blades blunt after stony ground', 0, 'Reaper blade', 6],
  ['HV-1', 243, 'OTHER', 'Cutter bar bent', 5600, 'Harvester cutter blade', 8],
  ['TR-2', 204, 'HYDRAULICS', 'Lift does not hold', 1500, 'Hydraulic hose', 1],
  ['TR-6', 176, 'OTHER', 'Battery dead', 0, 'Battery, 12 volt', 1],
  ['SD-1', 168, 'OTHER', 'Gear teeth broken', 700, 'Drill gear', 1],
  ['TR-3', 151, 'TYRE', 'Front tyre flat', 150, 'Front tyre tube', 1],
  ['HV-1', 88, 'OTHER', 'Chain came off', 0, 'Harvester chain link', 3],
  ['TR-5', 79, 'BELT', 'Fan belt torn', 0, 'Fan belt', 1],
  ['SD-4', 49, 'OTHER', 'Points worn down', 0, 'Drill furrow point', 5],
  ['TR-2', 26, 'OTHER', 'Rotavator blades broken in black soil', 0, 'Rotavator blade', 8],
  ['TR-1', 11, 'ENGINE', 'Hard to start, injector cleaned', 1100, 'Diesel filter', 1],
];

/** Engine hours since the last service. HV-1 is 80 hours over, TR-3 is nearly due. */
const SINCE_SERVICE: Record<string, number> = {
  'TR-1': 120,
  'TR-2': 64,
  'TR-3': 243,
  'TR-4': 187,
  'TR-5': 31,
  'TR-6': 151,
  'TR-7': 98,
  'TR-8': 205,
  'HV-1': 330,
  'HV-2': 172,
};

/** The mechanic's work so far: services, one finished repair, one machine still broken, and the store. */
export async function addUpkeep(manager: CurrentUser) {
  const mechanic = (await db
    .selectFrom('users')
    .select(['id', 'name', 'role'])
    .where('role', '=', 'MECHANIC')
    .executeTakeFirstOrThrow()) as CurrentUser;
  const partIds = new Map<string, number>();
  for (const [name, machineType, minStock, rupees, stock] of PARTS) {
    const { id } = await addPart(manager, { name, machineType, minStock, rupees });
    partIds.set(name, id);
    // Two more were bought than are left: the repair below used them.
    const used = name === 'Oil filter' || name === 'Hydraulic hose' ? 1 : 0;
    if (stock + used) await partBought(manager, id, { quantity: stock + used, rupees });
  }
  const machines = await machinesView();
  const idOf = (code: string) => machines.find((one) => one.code === code)!.id;

  // One repair of last week, and the services before it. Readings of the past are set directly.
  await db
    .insertInto('service_records')
    .values(
      machines
        .filter((one) => SINCE_SERVICE[one.code])
        .map((one) => ({
          machine_id: one.id,
          meter_reading: Math.round((one.meter ?? meterAtStart(one.id)) - SINCE_SERVICE[one.code]!),
          labour_paise: 80_000,
          note: 'Oil and filters changed',
          done_by: mechanic.id,
          done_at: atHour(addDays(today(), -40 - one.id), 15),
        })),
    )
    .execute();
  await db
    .updateTable('machines')
    .set({ service_every_hours: 250 })
    .where('type', 'in', DRIVEN)
    .execute();
  await addPastUpkeep(manager, mechanic, machines, partIds);
  const fresh = machines.find((one) => one.code === 'TR-5')!;
  await asIfAt(atHour(addDays(today(), -2), 19), () =>
    serviced(mechanic, fresh.id, {
      meterReading: fresh.meter ?? meterAtStart(fresh.id),
      parts: [{ partId: partIds.get('Oil filter')!, quantity: 1 }],
      labourRupees: 600,
      note: null,
    }),
  );
  const breakAndFind = async (code: string, note: string) => {
    await reportBreakdown(manager, {
      machineId: idOf(code),
      problem: 'HYDRAULICS',
      note,
      nothingDone: false,
    });
    return db
      .selectFrom('breakdowns')
      .select('id')
      .where('machine_id', '=', idOf(code))
      .where('fixed_at', 'is', null)
      .executeTakeFirstOrThrow();
  };
  const old = await breakAndFind('TR-8', 'Hose leaking');
  await repaired(mechanic, old.id, {
    parts: [{ partId: partIds.get('Hydraulic hose')!, quantity: 1 }],
    shopRupees: 0,
  });
  const reaper = await breakAndFind('SR-2', 'Oil leaking at the lift');
  await setReadyOn(mechanic, reaper.id, addDays(today(), 1));
  const open = await breakAndFind('SD-5', 'Lift arm bent');
  await setReadyOn(mechanic, open.id, addDays(today(), 2));
  // Told some hours ago, not at the moment the demo data was loaded.
  await sql`UPDATE breakdowns SET reported_at = reported_at - interval '3 hours'`.execute(db);
}

/** Years of services and repairs. Every part was bought some days before it was used. */
async function addPastUpkeep(
  manager: CurrentUser,
  mechanic: CurrentUser,
  machines: Awaited<ReturnType<typeof machinesView>>,
  partIds: Map<string, number>,
) {
  const priceOf = new Map(PARTS.map(([name, , , rupees]) => [name, rupees * 100]));
  const use = async (
    name: string,
    quantity: number,
    at: Date,
    work: { service_record_id: number } | { breakdown_id: number },
  ) => {
    const part = { part_id: partIds.get(name)!, price_paise: priceOf.get(name)! };
    const bought = { reason: 'BOUGHT', quantity, moved_by: manager.id };
    await db
      .insertInto('stock_moves')
      .values({ ...part, ...bought, at: new Date(+at - 4 * 86_400_000) })
      .execute();
    await db
      .insertInto('stock_moves')
      .values({ ...part, ...work, reason: 'USED', quantity: -quantity, moved_by: mechanic.id, at })
      .execute();
  };
  for (const one of machines.filter((machine) => SINCE_SERVICE[machine.code])) {
    const last = (one.meter ?? meterAtStart(one.id)) - SINCE_SERVICE[one.code]!;
    for (let n = one.code === NEW_MACHINE ? 0 : PAST_SERVICES; n > 0; n--) {
      const done_at = atHour(addDays(today(), -40 - one.id - n * 85), 14 + (n % 3));
      const { id } = await db
        .insertInto('service_records')
        .values({
          machine_id: one.id,
          meter_reading: Math.round(last - n * 246 + (one.id % 5)),
          labour_paise: (600 + ((n + one.id) % 4) * 150) * 100,
          note: n % 3 ? 'Oil and filters changed' : 'Oil, filters, and all bolts checked',
          done_by: mechanic.id,
          done_at,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      for (const name of SERVICE_PARTS[one.type] ?? [])
        await use(name, 1, done_at, { service_record_id: id });
    }
  }
  for (const [code, ago, problem, note, shop, part, quantity = 1] of PAST_REPAIRS) {
    const day = addDays(today(), -ago);
    const fixed_at = atHour(addDays(day, 1), 12);
    const { id } = await db
      .insertInto('breakdowns')
      .values({
        machine_id: machines.find((one) => one.code === code)!.id,
        problem: `${PROBLEMS[problem]}: ${note}`,
        reported_by: manager.id,
        reported_at: atHour(day, 9 + (ago % 7)),
        ready_on: addDays(day, 1),
        fixed_at,
        fixed_by: mechanic.id,
        repair_shop_paise: shop * 100,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (part) await use(part, quantity, fixed_at, { breakdown_id: id });
  }
}
