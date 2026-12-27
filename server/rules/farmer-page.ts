import type { z } from 'zod';
import { atHour, DAY_STARTS, dayOf } from '@shared/days.ts';
import { jobMinutes } from '@shared/job.ts';
import type { ownBookingInput, timesQuery } from '@shared/schemas.ts';
import type { BookingStatus } from '@shared/labels.ts';
import { db } from '../db.ts';
import { notFound } from '../errors.ts';
import { getBill } from './bills.ts';
import { createBookings } from './bookings.ts';
import { dayPlan } from './calendar.ts';
import { getFarmer } from './farmers.ts';
import { whatIsFree } from './free.ts';
import type { CurrentUser } from './login.ts';

// What a farmer sees and does alone. Whose data it is always comes from the login.

export async function farmerPage(user: CurrentUser) {
  const farmer = await getFarmer(user.id);
  // The newest bill. It also says what is left from the ones before.
  const [newest] = farmer.bills;
  const [free, agreed, office, times, tools, bill] = await Promise.all([
    whatIsFree(farmer.village_id),
    db
      .selectFrom('group_rates')
      .select(['rental_type_id', 'rate_paise'])
      .where('group_id', '=', farmer.group_id ?? 0)
      .execute(),
    db
      .selectFrom('users')
      .select(['name', 'phone'])
      .where('role', '=', 'MANAGER')
      .where('active', '=', true)
      .orderBy('id')
      .executeTakeFirst(),
    // Who comes, so the farmer knows whom to expect at the field.
    db
      .selectFrom('jobs as j')
      .innerJoin('bookings as b', 'b.id', 'j.booking_id')
      .innerJoin('calendar_blocks as c', (join) =>
        join.onRef('c.job_id', '=', 'j.id').on('c.operator_id', 'is not', null),
      )
      .innerJoin('users as u', 'u.id', 'c.operator_id')
      .select(['j.booking_id', 'j.status', 'u.name as operator', 'u.phone as operator_phone'])
      .where('b.farmer_id', '=', user.id)
      .where('j.status', 'in', ['PLANNED', 'STARTED'])
      .execute(),
    db
      .selectFrom('tool_rentals as o')
      .innerJoin('tools as t', 't.id', 'o.tool_id')
      .innerJoin('rental_types as r', 'r.id', 't.rental_type_id')
      .select(['o.id', 't.tag', 'r.code', 'r.name as rental', 'o.due_on', 'o.deposit_paise'])
      .where('o.farmer_id', '=', user.id)
      .where('o.returned_at', 'is', null)
      .execute(),
    newest ? getBill(newest.id) : null,
  ]);
  return {
    name: farmer.name,
    village: farmer.village,
    fields: farmer.fields,
    office: office ?? null,
    free: free.map((type) => ({
      ...type,
      rate_paise:
        agreed.find((rate) => rate.rental_type_id === type.id)?.rate_paise ?? type.rate_paise,
    })),
    bookings: farmer.bookings
      .filter((one) => ['WAITING', 'SCHEDULED'].includes(one.status) && !one.tool_out)
      .map((one) => ({
        ...one,
        status: one.status as BookingStatus,
        visit: times.find((time) => time.booking_id === one.id) ?? null,
      }))
      .sort((a, b) => +(a.planned_start ?? 0) - +(b.planned_start ?? 0)),
    messages: farmer.messages.slice(0, 3),
    tools,
    bill,
  };
}

/** From when until when a machine is free for one of the farmer's own fields, on one day. */
export async function ownDay(user: CurrentUser, ask: z.output<typeof timesQuery>) {
  const work = await db
    .selectFrom('fields as x')
    .innerJoin('rental_types as r', (join) => join.on('r.id', '=', ask.rentalTypeId))
    .select(['x.village_id', 'x.area_acres', 'r.minutes_per_acre'])
    .where('x.id', '=', ask.fieldId)
    .where('x.farmer_id', '=', user.id)
    .executeTakeFirst();
  if (!work?.minutes_per_acre) throw notFound('field');
  return dayPlan(db, {
    rentalTypeId: ask.rentalTypeId,
    villageId: work.village_id,
    minutes: jobMinutes(work.area_acres, work.minutes_per_acre),
    start: atHour(ask.from, DAY_STARTS),
  });
}

export async function bookOwn(user: CurrentUser, input: z.output<typeof ownBookingInput>) {
  const { fieldId, ...order } = input;
  const [saved] = await createBookings(user, {
    ...order,
    day: order.start ? dayOf(order.start) : order.day,
    source: 'FARMER_PAGE',
    families: [{ farmerId: user.id, fieldId }],
  });
  return saved!;
}
