import { sql } from 'kysely';
import { chargeFor, seasonOf } from '@shared/job.ts';
import type { RentalUnit } from '@shared/labels.ts';
import { dayOf } from '@shared/plan.ts';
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
  // Two jobs of one farmer can finish at the same moment, and both belong on the same bill.
  await tx.selectFrom('farmers').select('id').where('id', '=', job.farmer_id).forUpdate().execute();
  const mine = { farmer_id: job.farmer_id, season: seasonOf(dayOf(job.finished_at!)) };
  const bill =
    (await tx
      .selectFrom('bills')
      .select('id')
      .where('farmer_id', '=', mine.farmer_id)
      .where('season', '=', mine.season)
      .executeTakeFirst()) ??
    (await tx.insertInto('bills').values(mine).returning('id').executeTakeFirstOrThrow());
  await tx
    .insertInto('khata_entries')
    .values({
      bill_id: bill.id,
      job_id: jobId,
      quantity,
      unit: job.unit,
      rate_paise: job.rate_paise,
      amount_paise: amountPaise,
    })
    .execute();
}

const bills = () =>
  db
    .selectFrom('bills as i')
    .innerJoin('farmers as f', 'f.id', 'i.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .innerJoin('khata_entries as k', 'k.bill_id', 'i.id')
    .select(['i.id', 'i.season', 'i.farmer_id', 'f.name as farmer', 'f.phone', 'v.name as village'])
    .select((eb) => [
      eb.fn.countAll<number>().as('jobs'),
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
    .innerJoin('jobs as j', 'j.id', 'k.job_id')
    .innerJoin('bookings as b', 'b.id', 'j.booking_id')
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .innerJoin('fields as x', 'x.id', 'b.field_id')
    .select(['k.id', 'k.job_id', 'k.quantity', 'k.rate_paise', 'k.amount_paise'])
    .select((eb) => eb.ref('k.unit').$castTo<RentalUnit>().as('unit'))
    .select(['j.finished_at', 'j.area_acres', 'j.stuck_hours', 'r.name as rental'])
    .select(sql<number>`j.meter_end - j.meter_start`.as('engine_hours'))
    .select('x.name as field')
    .where('k.bill_id', '=', id)
    .orderBy('j.finished_at')
    .execute();
  return { ...bill, lines };
}
