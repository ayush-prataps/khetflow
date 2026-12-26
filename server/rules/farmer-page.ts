import type { z } from 'zod';
import type { ownBookingInput, timesQuery } from '@shared/schemas.ts';
import { seasonOf } from '@shared/job.ts';
import type { BookingStatus } from '@shared/labels.ts';
import { today } from '../clock.ts';
import { db } from '../db.ts';
import { notFound } from '../errors.ts';
import { getBill } from './bills.ts';
import { createBookings, timesForField } from './bookings.ts';
import { getFarmer } from './farmers.ts';
import { whatIsFree } from './free.ts';
import type { CurrentUser } from './login.ts';

// What a farmer sees and does alone. Whose data it is always comes from the login.

export async function farmerPage(user: CurrentUser) {
  const farmer = await getFarmer(user.id);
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
    db
      .selectFrom('bills')
      .select('id')
      .where('farmer_id', '=', user.id)
      .where('season', '=', seasonOf(today()))
      .executeTakeFirst(),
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
    bill: bill ? await getBill(bill.id) : null,
  };
}

export async function ownTimes(user: CurrentUser, ask: z.output<typeof timesQuery>) {
  await checkOwnField(user, ask.fieldId);
  // The farmer needs the day and time. Which tractor comes is the office's business.
  const days = await timesForField(ask);
  return days.map(({ day, rain, free }) => ({
    day,
    rain,
    free: free && { start: free.start, end: free.end },
  }));
}

export async function bookOwn(user: CurrentUser, input: z.output<typeof ownBookingInput>) {
  const { fieldId, ...order } = input;
  const [saved] = await createBookings(user, {
    ...order,
    source: 'FARMER_PAGE',
    families: [{ farmerId: user.id, fieldId }],
  });
  return saved!;
}

async function checkOwnField(user: CurrentUser, fieldId: number) {
  const field = await db
    .selectFrom('fields')
    .select('id')
    .where('id', '=', fieldId)
    .where('farmer_id', '=', user.id)
    .executeTakeFirst();
  if (!field) throw notFound('field');
}
