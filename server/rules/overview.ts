import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { db } from '../db.ts';
import { listRequests } from './requests.ts';

/** Choices used by the forms. */
export async function lookups() {
  const [villages, rentalTypes, groups] = await Promise.all([
    db
      .selectFrom('villages as v')
      .innerJoin('districts as d', 'd.id', 'v.district_id')
      .select(['v.id', 'v.name', 'd.name as district', 'd.acres_per_bigha'])
      .orderBy('v.name')
      .execute(),
    db
      .selectFrom('rental_types')
      .select(['id', 'code', 'name', 'unit', 'rate_paise'])
      .orderBy('sort_order')
      .execute(),
    db
      .selectFrom('farmer_groups as g')
      .innerJoin('villages as v', 'v.id', 'g.village_id')
      .leftJoin('farmers as h', 'h.id', 'g.head_farmer_id')
      .select(['g.id', 'g.name', 'v.name as village', 'h.name as head', 'h.phone as head_phone'])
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
  return { villages, rentalTypes, groups };
}

/** What needs attention right now. */
export async function todayView() {
  const startOfToday = sql<Date>`date_trunc('day', app_now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
  const [open, waiting, booked] = await Promise.all([
    listRequests({ status: 'NEW', page: 1 }),
    db
      .selectFrom('rental_types as r')
      .leftJoin('bookings as b', (join) =>
        join.onRef('b.rental_type_id', '=', 'r.id').on('b.status', '=', 'WAITING'),
      )
      .select(['r.id', 'r.name', 'r.unit'])
      .select((eb) => [
        eb.fn.count<number>('b.id').as('bookings'),
        eb.fn.coalesce(eb.fn.sum<number>('b.acres'), sql<number>`0`).as('acres'),
        eb.fn.min('b.wanted_from').as('first_wanted'),
      ])
      .groupBy(['r.id', 'r.name', 'r.unit', 'r.sort_order'])
      .orderBy('r.sort_order')
      .execute(),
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
  return { requests: open.rows.slice(0, 6), openRequests: open.total, waiting, booked };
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
