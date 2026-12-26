import { sql } from 'kysely';
import type { z } from 'zod';
import type { BookingListName, Crop, JobStatus, Source } from '@shared/labels.ts';
import type { bookingListQuery } from '@shared/schemas.ts';
import { timeGivenFrom } from '@shared/plan.ts';
import { today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { booked } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import { dropJob, lastDayToPlan, lockPlan } from './plan.ts';
import type { CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';
import { turnInQueue } from './queue.ts';

const PAGE = 50;
const MAX_DAYS_AHEAD = 365;

export interface BookingOrder {
  /** The saved call this came from. Without it, a new one is recorded now. */
  requestId?: number | null;
  source: Source;
  rentalTypeId: number;
  crop?: Crop | null;
  wantedFrom: string;
  wantedTo: string;
  families: { farmerId: number; fieldId?: number | null }[];
  /** Set when one person, such as a sarpanch, books for many families. */
  callerPhone?: string;
}

/**
 * Books one farmer or a whole group. Every family gets its own booking, turn and Hindi message.
 * All of it is saved together or not at all.
 */
export async function createBookings(user: CurrentUser, order: BookingOrder) {
  checkDates(order.wantedFrom, order.wantedTo);
  const saved = await db.transaction().execute(async (tx) => {
    const rental = await tx
      .selectFrom('rental_types')
      .selectAll()
      .where('id', '=', order.rentalTypeId)
      .executeTakeFirst();
    if (!rental) throw notFound('rental');
    const needsField = rental.unit !== 'DAY';
    if (needsField && !order.crop) throw invalid({ crop: 'Choose the crop' });
    if (needsField && order.families.some((family) => !family.fieldId))
      throw invalid({ fieldId: 'Choose the field' });

    const people = await loadFamilies(tx, order.families, rental.id, needsField);
    const request = await takeRequest(tx, user, order, order.callerPhone ?? people[0]!.phone);
    const rows = await tx
      .insertInto('bookings')
      .values(
        people.map((person) => ({
          request_id: request.id,
          farmer_id: person.farmer_id,
          rental_type_id: rental.id,
          field_id: person.field_id,
          crop: needsField ? order.crop : null,
          acres: person.area_acres,
          wanted_from: order.wantedFrom,
          wanted_to: order.wantedTo,
          asked_at: request.received_at,
          unit: rental.unit,
          // A farmer group's agreed rate, or else the normal one. Fixed now for the later bill.
          rate_paise: person.agreed_paise ?? rental.rate_paise,
          created_by: user.id,
        })),
      )
      .returning(['id', 'token_no', 'farmer_id', 'field_id'])
      .execute();

    const turns = await turnsFor(tx, rental.id);
    const results = rows.map((row, i) => {
      const person = people[i]!;
      const turn = turns.get(row.id)!;
      const message = booked({
        name: person.name,
        token: row.token_no,
        rental,
        turn,
        wantedFrom: order.wantedFrom,
        wantedTo: order.wantedTo,
        field: person.field_id
          ? {
              name: person.field!,
              acres: person.area_acres!,
              village: person.field_village!,
            }
          : undefined,
      });
      return {
        id: row.id,
        token: row.token_no,
        turn,
        rental: rental.name,
        farmer: person.name,
        phone: person.phone,
        message,
        farmerId: row.farmer_id,
        timeGivenFrom: timeGivenFrom(rental.unit, order.wantedFrom),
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
      user.id,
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

function checkDates(from: string, to: string) {
  const first = today();
  if (from < first) throw invalid({ wantedFrom: 'This day has already passed' });
  const last = new Date(Date.parse(first) + MAX_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  if (to > last) throw invalid({ wantedTo: 'Choose a day within one year' });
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
    .select(['x.id as field_id', 'x.name as field', 'x.area_acres', 'v.name as field_village'])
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
      return { ...rows[0]!, field_id: null, field: null, area_acres: null, field_village: null };
    const match = rows.find((row) => row.field_id === family.fieldId);
    if (!match) throw new AppError(400, `That field does not belong to ${rows[0]!.name}.`);
    return match;
  });
}

/** Uses the saved call, keeping its time, or records this conversation as a new one. */
async function takeRequest(tx: Db, user: CurrentUser, order: BookingOrder, phone: string) {
  const handled = { status: 'BOOKED', handled_by: user.id, handled_at: sql<Date>`app_now()` };
  if (!order.requestId) {
    return tx
      .insertInto('requests')
      .values({ source: order.source, phone, taken_by: user.id, ...handled })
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

async function turnsFor(tx: Db, rentalTypeId: number) {
  const rows = await tx
    .selectFrom('bookings')
    .select(['id', turnInQueue.as('turn')])
    .where('status', '=', 'WAITING')
    .where('rental_type_id', '=', rentalTypeId)
    .execute();
  return new Map(rows.map((row) => [row.id, row.turn]));
}

/** Without a rental, lists every machine but no tools, since only machines are given a time. */
export async function listBookings({
  list,
  rentalTypeId,
  page,
}: z.output<typeof bookingListQuery>) {
  // Turns are counted before the lists are split, so they match the farmer's message.
  const open = db
    .selectFrom('bookings')
    .selectAll()
    .select(turnInQueue.as('turn'))
    .select(
      sql<BookingListName>`CASE WHEN status = 'DONE' THEN 'DONE' WHEN status = 'SCHEDULED' THEN 'HAS_TIME'
        WHEN unit <> 'DAY' AND wanted_from > ${lastDayToPlan()} THEN 'LATER'
        ELSE 'NEEDS_TIME' END`.as('list'),
    )
    .where('status', '<>', 'CANCELLED')
    .where(
      rentalTypeId ? sql<boolean>`rental_type_id = ${rentalTypeId}` : sql<boolean>`unit <> 'DAY'`,
    );
  const [rows, counted] = await Promise.all([
    db
      .selectFrom(open.as('b'))
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('villages as v', 'v.id', 'f.village_id')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .leftJoin('jobs as j', (join) =>
        join.onRef('j.booking_id', '=', 'b.id').on('j.status', '<>', 'CALLED_OFF'),
      )
      .select(['b.id', 'b.token_no', 'b.turn', 'b.asked_at', 'b.wanted_from', 'b.wanted_to'])
      .select(['b.acres', 'b.farmer_id', 'b.rate_paise', 'b.unit', 'j.planned_start'])
      .select(['j.id as job_id', 'j.finished_at'])
      .select((eb) => eb.ref('j.status').$castTo<JobStatus | null>().as('job_status'))
      .select(['f.name as farmer', 'v.name as village', 'r.name as rental', 'x.name as field'])
      .where('b.list', '=', list)
      // Work still to do is read from the top, finished work from the latest.
      .orderBy('j.finished_at', 'desc')
      .orderBy('j.planned_start')
      .orderBy('b.asked_at')
      .orderBy('b.id')
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .execute(),
    db
      .selectFrom(open.as('b'))
      .select((eb) => ['b.list', eb.fn.countAll<number>().as('total')])
      .groupBy('b.list')
      .execute(),
  ]);
  const totalOf = (one: BookingListName) => counted.find((row) => row.list === one)?.total ?? 0;
  return {
    rows,
    total: totalOf(list),
    totals: {
      NEEDS_TIME: totalOf('NEEDS_TIME'),
      LATER: totalOf('LATER'),
      HAS_TIME: totalOf('HAS_TIME'),
      DONE: totalOf('DONE'),
    },
    pageSize: PAGE,
  };
}

export async function cancelBooking(user: CurrentUser, id: number, reason: string) {
  await db.transaction().execute(async (tx) => {
    await lockPlan(tx);
    const underWay = await tx
      .selectFrom('jobs')
      .select('id')
      .where('booking_id', '=', id)
      .where('status', '=', 'STARTED')
      .executeTakeFirst();
    if (underWay) throw new AppError(409, 'The operator has already started this job.');
    const booking = await tx
      .updateTable('bookings')
      .set({ status: 'CANCELLED', cancelled_reason: reason })
      .where('id', '=', id)
      .where('status', 'in', ['WAITING', 'SCHEDULED'])
      .returning('id')
      .executeTakeFirst();
    if (!booking) throw new AppError(409, 'This booking is already done or cancelled.');
    await dropJob(tx, id, `Booking cancelled: ${reason}`);
    await logActivity(tx, user.id, 'Cancelled booking', 'booking', id, reason);
  });
}
