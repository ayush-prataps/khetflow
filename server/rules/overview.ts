import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { today } from '../clock.ts';
import { db } from '../db.ts';
import { daysFrom } from './calendar.ts';
import { toolsView } from './tools.ts';

/** Choices used by the forms. */
export async function lookups() {
  const [villages, districts, rentalTypes, groups, diesel] = await Promise.all([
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
    db.selectFrom('diesel_price').select('paise_per_litre').executeTakeFirstOrThrow(),
  ]);
  return { villages, districts, rentalTypes, groups, dieselPaise: diesel.paise_per_litre };
}

/** What needs someone at the office today, in the order it is done. */
export async function todayView() {
  const startOfToday = sql<Date>`date_trunc('day', app_now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
  const [requests, broken, days, held, tools, booked] = await Promise.all([
    db
      .selectFrom('requests')
      .select((eb) => [
        eb.fn.countAll<number>().as('open'),
        eb.fn.min('received_at').as('longestWaitSince'),
      ])
      .where('status', '=', 'NEW')
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('breakdowns as d')
      .innerJoin('machines as m', 'm.id', 'd.machine_id')
      .select(['m.code', 'd.problem', 'd.ready_on'])
      .where('d.fixed_at', 'is', null)
      .orderBy('d.reported_at')
      .execute(),
    daysFrom(today()),
    db
      .selectFrom('jobs')
      .select((eb) => eb.fn.countAll<number>().as('jobs'))
      .where('status', '=', 'HELD')
      .executeTakeFirstOrThrow(),
    toolsView(),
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
  return {
    requests,
    broken,
    days,
    held: held.jobs,
    tools: {
      toCollect: tools.waiting.filter((one) => one.canCollect).length,
      late: tools.out.filter((one) => one.late_days > 0).length,
    },
    booked,
  };
}

/** For choosing who is away, and whom to call. */
export const operators = () =>
  db
    .selectFrom('users')
    .select(['id', 'name', 'phone'])
    .where('role', '=', 'OPERATOR')
    .where('active', '=', true)
    .orderBy('name')
    .execute();
