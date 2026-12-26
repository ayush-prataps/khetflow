import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { today } from '../clock.ts';
import { db } from '../db.ts';
import { countWithoutTime, daysFrom } from './plan.ts';

/** Choices used by the forms. */
export async function lookups() {
  const [villages, districts, rentalTypes, groups] = await Promise.all([
    db
      .selectFrom('villages as v')
      .innerJoin('districts as d', 'd.id', 'v.district_id')
      .select(['v.id', 'v.name', 'd.name as district', 'd.acres_per_bigha'])
      .orderBy('v.name')
      .execute(),
    db.selectFrom('districts').select(['id', 'name', 'acres_per_bigha']).orderBy('id').execute(),
    db
      .selectFrom('rental_types')
      .select(['id', 'code', 'name', 'unit', 'rate_paise'])
      .orderBy('sort_order')
      .execute(),
    db
      .selectFrom('farmer_groups as g')
      .innerJoin('villages as v', 'v.id', 'g.village_id')
      .leftJoin('farmers as h', 'h.id', 'g.head_farmer_id')
      .select(['g.id', 'g.name', 'g.village_id', 'v.name as village'])
      .select(['g.head_farmer_id', 'h.name as head', 'h.phone as head_phone'])
      .select(
        sql<number>`(SELECT count(*) FROM farmers m WHERE m.group_id = g.id)::int`.as('families'),
      )
      .select((eb) =>
        jsonArrayFrom(
          eb
            .selectFrom('group_rates as a')
            .select(['a.rental_type_id', 'a.rate_paise'])
            .whereRef('a.group_id', '=', 'g.id'),
        ).as('rates'),
      )
      .orderBy('g.name')
      .execute(),
  ]);
  return { villages, districts, rentalTypes, groups };
}

/** The day's work in the order it is done: call people back, give bookings a time, do the jobs. */
export async function todayView() {
  const startOfToday = sql<Date>`date_trunc('day', app_now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
  const [requests, needTime, days, held, booked] = await Promise.all([
    db
      .selectFrom('requests')
      .select((eb) => [
        eb.fn.countAll<number>().as('open'),
        eb.fn.min('received_at').as('longestWaitSince'),
      ])
      .where('status', '=', 'NEW')
      .executeTakeFirstOrThrow(),
    countWithoutTime(),
    daysFrom(today()),
    db
      .selectFrom('jobs')
      .select((eb) => eb.fn.countAll<number>().as('jobs'))
      .where('status', '=', 'HELD')
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('bookings')
      .select((eb) => [
        eb.fn.countAll<number>().as('bookings'),
        eb.fn.count<number>('farmer_id').distinct().as('farmers'),
        eb.fn.coalesce(eb.fn.sum<number>('acres'), sql<number>`0`).as('acres'),
      ])
      .where('created_at', '>=', startOfToday)
      .where('status', '!=', 'CANCELLED')
      .executeTakeFirstOrThrow(),
  ]);
  return { requests, needTime, days, held: held.jobs, booked };
}

export async function fleet() {
  const [machines, operators] = await Promise.all([
    db
      .selectFrom('machines')
      .select(['id', 'code', 'type', 'name'])
      .where('active', '=', true)
      .orderBy('code')
      .execute(),
    db
      .selectFrom('users')
      .select(['id', 'name', 'phone'])
      .where('role', '=', 'OPERATOR')
      .where('active', '=', true)
      .orderBy('name')
      .execute(),
  ]);
  return { machines, operators };
}
