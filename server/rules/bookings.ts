import { sql } from 'kysely';
import type { Crop, Source } from '@shared/labels.ts';
import { DAYS_SHOWN } from '@shared/days.ts';
import { acres, count, dayAndTime } from '@shared/format.ts';
import { jobMinutes } from '@shared/job.ts';
import { today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { booked, restBooked, strawBooked } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import { dayInstead, dropJob, giveTimes, lockCalendar, timesToChoose } from './calendar.ts';
import { staffId, type CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';

const MAX_DAYS_AHEAD = 365;
/** The straw reaper and the rest of a field are ours to arrange, so we look further ahead. */
const FOLLOW_UP_DAYS = 30;

export interface BookingOrder {
  /** The saved call this came from. Without it, a new one is recorded now. */
  requestId?: number | null;
  source: Source;
  rentalTypeId: number;
  crop?: Crop | null;
  /** The day of the work, or the day a tool is collected. */
  day: string;
  /** Tools only: the day it comes back. */
  until?: string | null;
  /** The time that was on screen. Without it, everyone gets the first free time from the day on. */
  start?: string | null;
  /** With this too, the first free time between the two. Farmers choose this way. */
  end?: string | null;
  families: { farmerId: number; fieldId?: number | null }[];
  /** Set when one person, such as a sarpanch, books for many families. */
  callerPhone?: string;
}

/** The first free time on each of the next days, for this field. */
export async function timesForField(ask: { rentalTypeId: number; fieldId: number; from: string }) {
  const field = await db
    .selectFrom('fields')
    .select(['village_id', 'area_acres'])
    .where('id', '=', ask.fieldId)
    .executeTakeFirst();
  if (!field) throw notFound('field');
  return timesToChoose({ ...ask, villageId: field.village_id, acres: field.area_acres });
}

/**
 * Books one farmer or a whole group, and gives each family its day and time at once.
 * The booking, the time and the Hindi message are saved together or not at all.
 */
export async function createBookings(user: CurrentUser, order: BookingOrder) {
  checkDay(order.day);
  const saved = await db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const rental = await tx
      .selectFrom('rental_types')
      .selectAll()
      .where('id', '=', order.rentalTypeId)
      .executeTakeFirst();
    if (!rental) throw notFound('rental');
    const isTool = rental.unit === 'DAY';
    if (isTool && !order.until) throw invalid({ until: 'Choose the day it comes back' });
    if (!isTool && !order.crop) throw invalid({ crop: 'Choose the crop' });
    if (!isTool && order.families.some((family) => !family.fieldId))
      throw invalid({ fieldId: 'Choose the field' });

    const people = await loadFamilies(tx, order.families, rental.id, !isTool);
    const wished = order.start && order.end && !isTool ? wishedHours(order, rental, people) : null;
    const request = await takeRequest(tx, user, order, order.callerPhone ?? people[0]!.phone);
    const rows = await tx
      .insertInto('bookings')
      .values(
        people.map((person) => ({
          request_id: request.id,
          farmer_id: person.farmer_id,
          rental_type_id: rental.id,
          field_id: person.field_id,
          crop: isTool ? null : order.crop,
          acres: person.area_acres,
          wanted_from: order.day,
          wanted_to: (isTool && order.until) || order.day,
          asked_at: request.received_at,
          unit: rental.unit,
          // A farmer group's agreed rate, or else the normal one. Fixed now for the later bill.
          rate_paise: person.agreed_paise ?? rental.rate_paise,
          created_by: staffId(user),
        })),
      )
      .returning(['id', 'token_no', 'farmer_id', 'field_id'])
      .execute();

    const times = isTool
      ? null
      : await giveTimes(
          tx,
          user,
          rows.map((row) => row.id),
          {
            from: order.day,
            days: DAYS_SHOWN,
            start: order.start ? new Date(order.start) : undefined,
            end: wished?.end,
          },
        );
    if (wished && !times!.get(rows[0]!.id))
      throw new AppError(409, 'This machine is not free at that time.', {
        code: 'NOT_FREE',
        instead: await dayInstead(tx, wished),
      });
    if (times) stopIfFull([...times.values()], order);
    const turns = isTool ? await toolTurns(tx, rental.id) : null;

    const results = rows.map((row, i) => {
      const person = people[i]!;
      const time = times?.get(row.id) ?? null;
      const turn = turns?.get(row.id) ?? null;
      const about = { farmer: person.name, token: row.token_no, code: rental.code };
      return {
        id: row.id,
        token: row.token_no,
        rental: rental.name,
        farmerId: row.farmer_id,
        farmer: person.name,
        phone: person.phone,
        time,
        /** Tools only: the place in line at the office. */
        turn,
        message: booked({
          ...about,
          start: time?.start,
          collect: turn ? { from: order.day, to: order.until!, turn } : undefined,
          field: person.field_id
            ? { name: person.field!, acres: person.area_acres!, village: person.field_village! }
            : undefined,
        }),
      };
    });
    await saveMessages(
      tx,
      results.map((result) => ({
        toPhone: result.phone,
        kind: 'BOOKED',
        body: result.message,
        farmerId: result.farmerId,
        requestId: request.id,
        bookingId: result.id,
      })),
    );
    await logActivity(
      tx,
      staffId(user),
      `Booked ${rental.name}`,
      'request',
      request.id,
      `${results.length} booking(s)`,
    );
    return results;
  });
  await sendWaitingMessages();
  return saved;
}

/** The hours a farmer gave must be long enough for the field. */
function wishedHours(
  order: BookingOrder,
  rental: { id: number; minutes_per_acre: number | null },
  people: { area_acres: number | null; village_id: number | null }[],
) {
  const [start, end] = [new Date(order.start!), new Date(order.end!)];
  const [{ area_acres, village_id }] = people as [(typeof people)[number]];
  const minutes = jobMinutes(area_acres!, rental.minutes_per_acre!);
  if (+end - +start < minutes * 60_000)
    throw invalid({ end: `This field needs ${minutes} minutes. Choose a later end` });
  return { rentalTypeId: rental.id, villageId: village_id!, minutes, start, end };
}

function checkDay(day: string) {
  const first = today();
  if (day < first) throw invalid({ day: 'This day has already passed' });
  const last = new Date(Date.parse(first) + MAX_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  if (day > last) throw invalid({ day: 'Choose a day within one year' });
}

/** A booking without a time is no promise, so nothing is saved unless every family gets one. */
function stopIfFull(times: (object | null)[], order: BookingOrder) {
  const placed = times.filter(Boolean).length;
  if (placed === times.length) return;
  if (order.start)
    throw new AppError(409, 'Someone else has just taken that time. Please choose again.', {
      code: 'TIME_TAKEN',
    });
  throw new AppError(
    409,
    times.length === 1
      ? 'Everything is full for the next 7 days. Choose a later day.'
      : `Only ${placed} of ${count(times.length, 'family', 'families')} fit in these 7 days. Choose fewer families or a later day.`,
    { code: 'FULL' },
  );
}

async function loadFamilies(
  tx: Db,
  families: BookingOrder['families'],
  rentalTypeId: number,
  needsField: boolean,
) {
  const found = await tx
    .selectFrom('farmers as f')
    .leftJoin('fields as x', 'x.farmer_id', 'f.id')
    .leftJoin('villages as v', 'v.id', 'x.village_id')
    .leftJoin('group_rates as a', (join) =>
      join.onRef('a.group_id', '=', 'f.group_id').on('a.rental_type_id', '=', rentalTypeId),
    )
    .select(['f.id as farmer_id', 'f.name', 'f.phone', 'a.rate_paise as agreed_paise'])
    .select(['x.id as field_id', 'x.name as field', 'x.area_acres', 'x.village_id'])
    .select('v.name as field_village')
    .where(
      'f.id',
      'in',
      families.map((family) => family.farmerId),
    )
    .execute();
  return families.map((family) => {
    const rows = found.filter((row) => row.farmer_id === family.farmerId);
    if (!rows.length) throw notFound('farmer');
    if (!needsField)
      return {
        ...rows[0]!,
        field_id: null,
        field: null,
        area_acres: null,
        village_id: null,
        field_village: null,
      };
    const match = rows.find((row) => row.field_id === family.fieldId);
    if (!match) throw new AppError(400, `That field does not belong to ${rows[0]!.name}.`);
    return match;
  });
}

/** Uses the saved call, keeping its time, or records this conversation as a new one. */
async function takeRequest(tx: Db, user: CurrentUser, order: BookingOrder, phone: string) {
  const handled = {
    status: 'BOOKED',
    handled_by: staffId(user),
    handled_at: sql<Date>`app_now()`,
  };
  if (!order.requestId) {
    return tx
      .insertInto('requests')
      .values({ source: order.source, phone, taken_by: staffId(user), ...handled })
      .returning(['id', 'received_at'])
      .executeTakeFirstOrThrow();
  }
  const request = await tx
    .updateTable('requests')
    .set(handled)
    .where('id', '=', order.requestId)
    .where('status', '=', 'NEW')
    .returning(['id', 'received_at'])
    .executeTakeFirst();
  if (!request) throw new AppError(409, 'Someone has already dealt with this request.');
  return request;
}

/** Whoever asked first collects first, counted per kind of tool. */
export const turnInLine = sql<number>`
  (row_number() OVER (PARTITION BY rental_type_id, status ORDER BY asked_at, id))::int`;

async function toolTurns(tx: Db, rentalTypeId: number) {
  const rows = await tx
    .selectFrom('bookings')
    .select(['id', turnInLine.as('turn')])
    .where('status', '=', 'WAITING')
    .where('rental_type_id', '=', rentalTypeId)
    .execute();
  return new Map(rows.map((row) => [row.id, row.turn]));
}

/** Farmers cancel their own bookings, staff cancel any. The time is free again at once. */
export async function cancelBooking(user: CurrentUser, id: number, reason: string) {
  await db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const booking = await tx
      .selectFrom('bookings as b')
      .leftJoin('jobs as j', (join) =>
        join.onRef('j.booking_id', '=', 'b.id').on('j.status', '<>', 'CALLED_OFF'),
      )
      .select(['b.status', 'b.unit', 'b.farmer_id', 'j.status as job_status'])
      .where('b.id', '=', id)
      .executeTakeFirst();
    if (!booking || (user.role === 'FARMER' && booking.farmer_id !== user.id))
      throw notFound('booking');
    if (booking.job_status === 'STARTED')
      throw new AppError(409, 'The operator has already started this job.');
    if (booking.unit === 'DAY' && booking.status === 'SCHEDULED')
      throw new AppError(409, 'This tool is with the farmer. Take it back on the Tools page.');
    if (!['WAITING', 'SCHEDULED'].includes(booking.status))
      throw new AppError(409, 'This booking is already done or cancelled.');
    await tx
      .updateTable('bookings')
      .set({ status: 'CANCELLED', cancelled_reason: reason })
      .where('id', '=', id)
      .execute();
    await dropJob(tx, id, `Booking cancelled: ${reason}`);
    await logActivity(tx, staffId(user), 'Cancelled booking', 'booking', id, reason);
  });
}

/**
 * What a finished job leads to, booked at once with a time of its own:
 * the rest of a field that was left half done, or the straw reaper after a harvest.
 */
export async function bookWhatFollows(
  tx: Db,
  user: CurrentUser,
  bookingId: number,
  leftAcres: number,
) {
  const done = await tx
    .selectFrom('bookings as b')
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
    .innerJoin('fields as x', 'x.id', 'b.field_id')
    .select(['b.request_id', 'b.farmer_id', 'b.field_id', 'b.crop', 'b.asked_at', 'b.unit'])
    .select(['b.rental_type_id', 'b.rate_paise', 'r.code', 'x.area_acres', 'f.name', 'f.phone'])
    .select('f.group_id')
    .where('b.id', '=', bookingId)
    .executeTakeFirstOrThrow();
  if (!leftAcres && done.code !== 'HARVESTER') return;
  const next = leftAcres
    ? { ...done, acres: leftAcres }
    : { ...(await strawReaperFor(tx, done.group_id)), acres: done.area_acres };
  const open = await tx
    .selectFrom('bookings')
    .select('id')
    .where('field_id', '=', done.field_id)
    .where('rental_type_id', '=', next.rental_type_id)
    .where('status', 'in', ['WAITING', 'SCHEDULED'])
    .executeTakeFirst();
  if (open) return;
  const from = today();
  const row = await tx
    .insertInto('bookings')
    .values({
      request_id: done.request_id,
      farmer_id: done.farmer_id,
      field_id: done.field_id,
      crop: done.crop,
      // The farmer keeps the turn of the first call.
      asked_at: done.asked_at,
      rental_type_id: next.rental_type_id,
      unit: next.unit,
      rate_paise: next.rate_paise,
      acres: next.acres,
      wanted_from: from,
      wanted_to: from,
      created_by: staffId(user),
      follow_up_of: bookingId,
    })
    .returning(['id', 'token_no'])
    .executeTakeFirstOrThrow();
  const time = (await giveTimes(tx, user, [row.id], { from, days: FOLLOW_UP_DAYS })).get(row.id);
  if (!time) {
    // Nobody may be forgotten, so the office gets a call to make instead.
    await tx.deleteFrom('bookings').where('id', '=', row.id).execute();
    await tx
      .insertInto('requests')
      .values({
        source: 'CALL',
        phone: done.phone,
        note: `${leftAcres ? `${acres(leftAcres)} left` : 'Straw reaper after the harvest'}: no free time found, please call`,
      })
      .execute();
    return;
  }
  const about = { farmer: done.name, token: row.token_no, code: next.code, start: time.start };
  await saveMessages(tx, [
    {
      toPhone: done.phone,
      kind: leftAcres ? 'REST_BOOKED' : 'STRAW_BOOKED',
      body: leftAcres ? restBooked({ ...about, acres: leftAcres }) : strawBooked(about),
      farmerId: done.farmer_id,
      bookingId: row.id,
    },
  ]);
  await logActivity(
    tx,
    null,
    leftAcres ? 'Booked the rest of the field' : 'Booked straw reaper',
    'booking',
    row.id,
    dayAndTime(time.start),
  );
}

async function strawReaperFor(tx: Db, groupId: number | null) {
  const reaper = await tx
    .selectFrom('rental_types as r')
    .leftJoin('group_rates as a', (join) =>
      join.onRef('a.rental_type_id', '=', 'r.id').on('a.group_id', '=', groupId ?? 0),
    )
    .select(['r.id as rental_type_id', 'r.code', 'r.unit'])
    .select(sql<number>`coalesce(a.rate_paise, r.rate_paise)`.as('rate_paise'))
    .where('r.code', '=', 'STRAW_REAPER')
    .executeTakeFirstOrThrow();
  return reaper;
}
