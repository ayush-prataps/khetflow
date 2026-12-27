import { sql } from 'kysely';
import { addDays, atHour } from '@shared/days.ts';
import { DRIVEN, type MachineType } from '@shared/labels.ts';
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

  // One pump is left and three farmers asked for one.
  const pump = tools.find((one) => one.tag === 'WP-10')!;
  for (const [i, farmer] of farmers.slice(200, 203).entries())
    await asIfAt(atHour(addDays(today(), -1), 15 + i), () =>
      createBookings(manager, {
        source: 'CALL',
        rentalTypeId: pump.rental_type_id,
        day: today(),
        until: addDays(today(), 2),
        families: [{ farmerId: farmer.id }],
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
  const open = await breakAndFind('SD-5', 'Lift arm bent');
  await setReadyOn(mechanic, open.id, addDays(today(), 2));
  // Told some hours ago, not at the moment the demo data was loaded.
  await sql`UPDATE breakdowns SET reported_at = reported_at - interval '3 hours'`.execute(db);
}
