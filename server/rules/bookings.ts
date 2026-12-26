import { sql } from 'kysely';
import type { z } from 'zod';
import { fieldNameInHindi } from '@shared/field-names.ts';
import type { Crop, Source } from '@shared/labels.ts';
import type { bookingListQuery } from '@shared/schemas.ts';
import { today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { booked, cancelled, groupBooked } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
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
  /** Set when one person books for many families. They get a summary message. */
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

    const people = await loadFamilies(tx, order.families, needsField);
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
          rate_paise: rental.rate_paise,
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
        name: person.name_hi ?? person.name,
        token: row.token_no,
        rental: rental.name_hi,
        turn,
        wantedFrom: order.wantedFrom,
        wantedTo: order.wantedTo,
        field: person.field_id
          ? {
              name: fieldNameInHindi(person.field!),
              acres: person.area_acres!,
              village: person.field_village!,
            }
          : undefined,
      });
      return {
        id: row.id,
        token: row.token_no,
        turn,
        farmer: person.name,
        phone: person.phone,
        message,
        farmerId: row.farmer_id,
      };
    });
    await saveMessages(tx, [
      ...results.map((result) => ({
        toPhone: result.phone,
        kind: 'BOOKED' as const,
        body: result.message,
        farmerId: result.farmerId,
        requestId: request.id,
        bookingId: result.id,
      })),
      ...(order.callerPhone
        ? [
            {
              toPhone: order.callerPhone,
              kind: 'GROUP_BOOKED' as const,
              body: groupBooked(results.length, rental.name_hi, order.wantedFrom, order.wantedTo),
              requestId: request.id,
            },
          ]
        : []),
    ]);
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

async function loadFamilies(tx: Db, families: BookingOrder['families'], needsField: boolean) {
  const found = await tx
    .selectFrom('farmers as f')
    .leftJoin('fields as x', 'x.farmer_id', 'f.id')
    .leftJoin('villages as v', 'v.id', 'x.village_id')
    .select(['f.id as farmer_id', 'f.name', 'f.name_hi', 'f.phone'])
    .select(['x.id as field_id', 'x.name as field', 'x.area_acres', 'v.name_hi as field_village'])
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

export async function listBookings({
  status,
  rentalTypeId,
  page,
}: z.output<typeof bookingListQuery>) {
  const inStatus = db
    .selectFrom('bookings')
    .selectAll()
    .select(turnInQueue.as('turn'))
    .where('status', '=', status)
    .$if(!!rentalTypeId, (query) => query.where('rental_type_id', '=', rentalTypeId!));
  const [rows, counted] = await Promise.all([
    db
      .selectFrom(inStatus.as('b'))
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('villages as v', 'v.id', 'f.village_id')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .select([
        'b.id',
        'b.token_no',
        'b.turn',
        'b.status',
        'b.asked_at',
        'b.wanted_from',
        'b.wanted_to',
      ])
      .select(['b.acres', 'b.crop', 'b.farmer_id', 'b.cancelled_reason', 'b.rate_paise', 'b.unit'])
      .select([
        'f.name as farmer',
        'f.phone',
        'v.name as village',
        'r.name as rental',
        'x.name as field',
      ])
      .orderBy('b.asked_at')
      .orderBy('b.id')
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .execute(),
    db
      .selectFrom(inStatus.as('b'))
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .executeTakeFirstOrThrow(),
  ]);
  return { rows, total: counted.total, pageSize: PAGE };
}

export async function cancelBooking(user: CurrentUser, id: number, reason: string) {
  await db.transaction().execute(async (tx) => {
    const booking = await tx
      .updateTable('bookings')
      .set({ status: 'CANCELLED', cancelled_reason: reason })
      .where('id', '=', id)
      .where('status', '=', 'WAITING')
      .returning(['token_no', 'farmer_id'])
      .executeTakeFirst();
    if (!booking) throw new AppError(409, 'This booking is no longer waiting.');
    const farmer = await tx
      .selectFrom('farmers')
      .select(['name', 'name_hi', 'phone'])
      .where('id', '=', booking.farmer_id)
      .executeTakeFirstOrThrow();
    await saveMessages(tx, [
      {
        toPhone: farmer.phone,
        kind: 'CANCELLED',
        body: cancelled(farmer.name_hi ?? farmer.name, booking.token_no),
        farmerId: booking.farmer_id,
        bookingId: id,
      },
    ]);
    await logActivity(tx, user.id, 'Cancelled booking', 'booking', id, reason);
  });
  await sendWaitingMessages();
}
