import { sql } from 'kysely';
import { chargeFor, seasonOf } from '@shared/job.ts';
import type { RentalUnit } from '@shared/labels.ts';
import { dayOf } from '@shared/days.ts';
import { today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { notFound } from '../errors.ts';

const PAGE = 50;

/** Writes one line on the farmer's bill, worked out from the job record and nothing else. */
export async function addToBill(tx: Db, jobId: number) {
  const job = await tx
    .selectFrom('jobs as j')
    .innerJoin('bookings as b', 'b.id', 'j.booking_id')
    .select(['j.finished_at', 'j.meter_start', 'j.meter_end', 'j.area_acres', 'j.stuck_hours'])
    .select(['b.farmer_id', 'b.rate_paise', 'b.unit'])
    .where('j.id', '=', jobId)
    .executeTakeFirstOrThrow();
  const { quantity, amountPaise } = chargeFor({
    unit: job.unit as RentalUnit,
    ratePaise: job.rate_paise,
    meterStart: job.meter_start!,
    meterEnd: job.meter_end!,
    acres: job.area_acres!,
    stuckHours: job.stuck_hours!,
  });
  await tx
    .insertInto('khata_entries')
    .values({
      kind: 'JOB',
      bill_id: await billOf(tx, job.farmer_id, dayOf(job.finished_at!)),
      job_id: jobId,
      quantity,
      unit: job.unit,
      rate_paise: job.rate_paise,
      amount_paise: amountPaise,
    })
    .execute();
}

/** The farmer's bill of the season, started with its first line. */
async function billOf(tx: Db, farmer_id: number, day: string) {
  // Two things of one farmer can be billed at the same moment, and both belong on the same bill.
  await tx.selectFrom('farmers').select('id').where('id', '=', farmer_id).forUpdate().execute();
  const mine = { farmer_id, season: seasonOf(day) };
  const bill =
    (await tx
      .selectFrom('bills')
      .select('id')
      .where('farmer_id', '=', mine.farmer_id)
      .where('season', '=', mine.season)
      .executeTakeFirst()) ??
    (await tx.insertInto('bills').values(mine).returning('id').executeTakeFirstOrThrow());
  return bill.id;
}

/** A returned tool: the days, the late days on their own line, and damage above the deposit. */
export async function addToolToBill(
  tx: Db,
  tool: {
    rentalId: number;
    farmerId: number;
    ratePaise: number;
    days: number;
    lateDays: number;
    extraDamagePaise: number;
  },
) {
  const bill_id = await billOf(tx, tool.farmerId, today());
  const lines = [
    { kind: 'TOOL_RENT', quantity: tool.days, unit: 'DAY', rate_paise: tool.ratePaise },
    { kind: 'TOOL_LATE', quantity: tool.lateDays, unit: 'DAY', rate_paise: tool.ratePaise },
    {
      kind: 'TOOL_DAMAGE',
      quantity: tool.extraDamagePaise ? 1 : 0,
      unit: 'ONCE',
      rate_paise: tool.extraDamagePaise,
    },
  ].filter((line) => line.quantity > 0);
  await tx
    .insertInto('khata_entries')
    .values(
      lines.map((line) => ({
        ...line,
        bill_id,
        tool_rental_id: tool.rentalId,
        amount_paise: line.quantity * line.rate_paise,
      })),
    )
    .execute();
  return bill_id;
}

const bills = () =>
  db
    .selectFrom('bills as i')
    .innerJoin('farmers as f', 'f.id', 'i.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .innerJoin('khata_entries as k', 'k.bill_id', 'i.id')
    .select(['i.id', 'i.season', 'i.farmer_id', 'f.name as farmer', 'f.phone', 'v.name as village'])
    .select((eb) => [
      eb.fn.countAll<number>().as('entries'),
      eb.fn.sum<number>('k.amount_paise').as('total_paise'),
      eb.fn.max('k.created_at').as('changed_at'),
    ])
    .groupBy(['i.id', 'f.id', 'v.id']);

/** The bill that changed last comes first. */
export async function listBills(page: number) {
  const [rows, { total }] = await Promise.all([
    bills()
      .orderBy('changed_at', 'desc')
      .orderBy('i.id', 'desc')
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .execute(),
    db
      .selectFrom('bills')
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .executeTakeFirstOrThrow(),
  ]);
  return { rows, total, pageSize: PAGE };
}

export async function getBill(id: number) {
  const bill = await bills().where('i.id', '=', id).executeTakeFirst();
  if (!bill) throw notFound('bill');
  const lines = await db
    .selectFrom('khata_entries as k')
    .leftJoin('jobs as j', 'j.id', 'k.job_id')
    .leftJoin('tool_rentals as o', 'o.id', 'k.tool_rental_id')
    .leftJoin('tools as t', 't.id', 'o.tool_id')
    .innerJoin('bookings as b', (join) =>
      join.on((eb) => eb('b.id', '=', eb.fn.coalesce('j.booking_id', 'o.booking_id'))),
    )
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .leftJoin('fields as x', 'x.id', 'b.field_id')
    .select(['k.id', 'k.job_id', 'k.quantity', 'k.rate_paise', 'k.amount_paise'])
    .select((eb) => [
      eb.ref('k.kind').$castTo<LineKind>().as('kind'),
      eb.ref('k.unit').$castTo<RentalUnit | 'ONCE'>().as('unit'),
    ])
    .select(['j.finished_at', 'j.area_acres', 'j.stuck_hours', 'r.name as rental', 'r.code'])
    .select([
      'o.out_at',
      'o.returned_at',
      'o.due_on',
      'o.damage_note',
      'o.damage_photo_id',
      't.tag',
    ])
    .select(['o.damage_paise', 'o.deposit_used_paise', 'o.refund_paise'])
    .select(sql<number | null>`j.meter_end - j.meter_start`.as('engine_hours'))
    .select('x.name as field')
    .where('k.bill_id', '=', id)
    .orderBy(sql`coalesce(j.finished_at, o.returned_at)`)
    .orderBy('k.id')
    .execute();
  return { ...bill, lines };
}
type LineKind = 'JOB' | 'TOOL_RENT' | 'TOOL_LATE' | 'TOOL_DAMAGE';
