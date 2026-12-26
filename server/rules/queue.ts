import { sql } from 'kysely';
import { db } from '../db.ts';
import { notFound } from '../errors.ts';

/**
 * The fair order, in one place: whoever asked first picks first, counted per kind of machine
 * among those still waiting for a time.
 * Two requests at the same moment go by the order they were saved.
 */
export const turnInQueue = sql<number>`
  (row_number() OVER (PARTITION BY rental_type_id, status ORDER BY asked_at, id))::int`;

/** What anyone may see without logging in: who asked when, and whose turn it is. No phone numbers. */
export async function publicQueue(rentalTypeId?: number) {
  const types = await db
    .selectFrom('rental_types')
    .select(['id', 'name', 'unit'])
    .orderBy('sort_order')
    .execute();
  const type = rentalTypeId ? types.find((one) => one.id === rentalTypeId) : types[0];
  if (!type) throw notFound('machine');
  const inQueue = db
    .selectFrom('bookings')
    .selectAll()
    .select(turnInQueue.as('turn'))
    .where('rental_type_id', '=', type.id)
    .where('status', 'in', ['WAITING', 'SCHEDULED']);
  const rows = await db
    .selectFrom(inQueue.as('b'))
    .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .leftJoin('jobs as j', (join) =>
      join.onRef('j.booking_id', '=', 'b.id').on('j.status', '<>', 'CALLED_OFF'),
    )
    .select(['b.token_no', 'b.asked_at', 'f.name as farmer', 'v.name as village'])
    .select(['b.turn', 'b.wanted_from', 'b.wanted_to', 'j.planned_start'])
    .where((eb) =>
      eb.or([eb('b.status', '=', 'WAITING'), eb('j.planned_end', '>', sql<Date>`app_now()`)]),
    )
    .orderBy('b.asked_at')
    .orderBy('b.id')
    .execute();
  return { types, type, rows };
}
