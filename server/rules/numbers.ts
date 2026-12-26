import { sql } from 'kysely';
import { atHour, dayOf, daysBetween, weekStart } from '@shared/days.ts';
import { payFor, seasonStart, splitEqually } from '@shared/job.ts';
import type { MachineType, Period } from '@shared/labels.ts';
import { costOf, type MachineNumbers, type Numbers, type VillageDues } from '@shared/numbers.ts';
import { today } from '../clock.ts';
import { db } from '../db.ts';
import { unpaidBills } from './payments.ts';
import { upkeepSince } from './upkeep.ts';

const total = <T>(items: T[], value: (item: T) => number) =>
  items.reduce((sum, item) => sum + value(item), 0);
const tenths = (value: number) => Math.round(value * 10) / 10;

/** What each machine earned and cost, who sat idle and who still owes. All from the same records. */
export async function businessNumbers(period: Period): Promise<Numbers> {
  const to = today();
  const from = { TODAY: to, WEEK: weekStart(to), SEASON: seasonStart(to) }[period];
  const since = atHour(from, 0);
  const [machines, jobs, diesel, tools, received, unpaid] = await Promise.all([
    db
      .selectFrom('machines as m')
      .leftJoin('loans as l', 'l.machine_id', 'm.id')
      .select(['m.id', 'm.code', 'm.name', 'm.active', 'l.emi_paise'])
      .select((eb) => eb.ref('m.type').$castTo<MachineType>().as('type'))
      .select(upkeepSince(since).as('upkeep_paise'))
      .orderBy('m.id')
      .execute(),
    db
      .selectFrom('jobs as j')
      .leftJoin('khata_entries as k', 'k.job_id', 'j.id')
      .select(['j.id', 'j.finished_at', 'j.pay_per_hour_paise', 'k.amount_paise'])
      .select([
        sql<number>`j.meter_end - j.meter_start`.as('hours'),
        sql<number[]>`(SELECT array_agg(c.machine_id ORDER BY c.machine_id) FROM calendar_blocks c
          WHERE c.job_id = j.id AND c.machine_id IS NOT NULL)`.as('machine_ids'),
      ])
      .where('j.finished_at', '>=', since)
      .execute(),
    db
      .selectFrom('diesel_fills')
      .select('machine_id')
      .select(sql<number>`sum(round(litres * paise_per_litre))`.as('paise'))
      .where('filled_at', '>=', since)
      .groupBy('machine_id')
      .execute(),
    // Rent only. Damage money pays for the repair, and a deposit belongs to the farmer.
    db
      .selectFrom('khata_entries as k')
      .innerJoin('tool_rentals as o', 'o.id', 'k.tool_rental_id')
      .innerJoin('tools as t', 't.id', 'o.tool_id')
      .innerJoin('rental_types as r', 'r.id', 't.rental_type_id')
      .select((eb) => ['r.name', eb.fn.sum<number>('k.amount_paise').as('incomePaise')])
      .where('k.kind', 'in', ['TOOL_RENT', 'TOOL_LATE'])
      .where('o.returned_at', '>=', since)
      .groupBy(['r.id', 'r.name'])
      .orderBy('r.sort_order')
      .execute(),
    db
      .selectFrom('payments as p')
      .leftJoin('payments as undo', 'undo.undoes', 'p.id')
      .select((eb) => ['p.method', eb.fn.sum<number>('p.amount_paise').as('paise')])
      .where('p.received_at', '>=', since)
      // A payment typed wrong never came in, so it counts on no day.
      .where('p.undoes', 'is', null)
      .where('undo.id', 'is', null)
      .groupBy('p.method')
      .execute(),
    unpaidBills(),
  ]);

  const rows = machines.map((machine) => {
    const mine = jobs.filter((job) => job.machine_ids.includes(machine.id));
    /** This machine's part of what the job earned or cost. */
    const share = (job: (typeof jobs)[number], paise: number) =>
      splitEqually(paise, job.machine_ids.length)[job.machine_ids.indexOf(machine.id)]!;
    const row: MachineNumbers = {
      id: machine.id,
      code: machine.code,
      name: machine.name,
      type: machine.type,
      incomePaise: total(mine, (job) => share(job, job.amount_paise ?? 0)),
      dieselPaise: diesel.find((fill) => fill.machine_id === machine.id)?.paise ?? 0,
      payPaise: total(mine, (job) => share(job, payFor(job.hours, job.pay_per_hour_paise!))),
      upkeepPaise: machine.upkeep_paise,
      leftPaise: 0,
      hours: tenths(total(mine, (job) => job.hours)),
      daysWorked: new Set(mine.map((job) => dayOf(job.finished_at!))).size,
      emiPaise: machine.emi_paise,
    };
    return { ...row, leftPaise: row.incomePaise - costOf(row), active: machine.active };
  });
  // A removed machine stays in the numbers for as long as it earned or cost something.
  const shown = rows
    .filter((row) => row.active || row.daysWorked || costOf(row))
    .map(({ active: _, ...row }) => row)
    .sort(
      (a, b) =>
        Number(b.daysWorked > 0) - Number(a.daysWorked > 0) ||
        b.leftPaise - a.leftPaise ||
        a.id - b.id,
    );
  const incomePaise =
    total(shown, (row) => row.incomePaise) + total(tools, (tool) => tool.incomePaise);
  const costPaise = total(shown, costOf);
  const inMethod = (method: string) => received.find((one) => one.method === method)?.paise ?? 0;
  return {
    period,
    from,
    to,
    days: daysBetween(from, to) + 1,
    machines: shown,
    tools,
    incomePaise,
    costPaise,
    leftPaise: incomePaise - costPaise,
    received: { cashPaise: inMethod('CASH'), upiPaise: inMethod('UPI') },
    notConfirmed: jobs.filter((job) => job.amount_paise === null).length,
    owedPaise: total(unpaid, (bill) => bill.owed_paise),
    villages: byVillage(unpaid),
  };
}

/** The village that owes most comes first, and in it the farmer who owes most. */
function byVillage(bills: Awaited<ReturnType<typeof unpaidBills>>) {
  const villages = new Map<string, VillageDues>();
  for (const bill of bills) {
    const village = villages.get(bill.village) ?? {
      village: bill.village,
      owedPaise: 0,
      farmers: [],
    };
    village.owedPaise += bill.owed_paise;
    village.farmers.push({
      id: bill.farmer_id,
      name: bill.farmer,
      billId: bill.id,
      owedPaise: bill.owed_paise,
      promisedOn: bill.promised_on,
    });
    villages.set(bill.village, village);
  }
  return [...villages.values()].sort((a, b) => b.owedPaise - a.owedPaise);
}
