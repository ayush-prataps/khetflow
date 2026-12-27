import { sql } from 'kysely';
import { today } from '../clock.ts';
import { db } from '../db.ts';
import { notFound } from '../errors.ts';
import { turnInLine } from './bookings.ts';
import { timesToChoose } from './calendar.ts';
import { toolsFree } from './tools.ts';

/** A usual field, to say roughly when a machine is free before a field is chosen. */
const USUAL_ACRES = 3;

/** What can be hired now: the first free time of each machine, and how many tools are left. */
export async function whatIsFree(villageId?: number) {
  const [types, village, tools] = await Promise.all([
    db
      .selectFrom('rental_types')
      .select(['id', 'code', 'name', 'unit', 'rate_paise', 'minutes_per_acre'])
      .orderBy('sort_order')
      .execute(),
    villageId ??
      db
        .selectFrom('villages')
        .select((eb) => eb.fn.min('id').as('id'))
        .executeTakeFirstOrThrow()
        .then((first) => first.id),
    toolsFree(),
  ]);
  return Promise.all(
    types.map(async (type) => {
      if (type.unit === 'DAY')
        return { ...type, firstFree: null, toolsLeft: tools.get(type.id) ?? 0 };
      const days = await timesToChoose({
        rentalTypeId: type.id,
        villageId: village,
        acres: USUAL_ACRES,
        from: today(),
      });
      return {
        ...type,
        firstFree: days.find((one) => one.free)?.free?.start ?? null,
        toolsLeft: null,
      };
    }),
  );
}

/**
 * Open to everyone without a login: what is free, and who comes when. Anyone can check that
 * nobody was put in front of them. No phone numbers.
 */
export async function publicPage(rentalTypeId?: number) {
  const types = await whatIsFree();
  const type = rentalTypeId ? types.find((one) => one.id === rentalTypeId) : types[0];
  if (!type) throw notFound('machine');
  const open = db
    .selectFrom('bookings')
    .selectAll()
    .select(turnInLine.as('turn'))
    .where('rental_type_id', '=', type.id)
    .where('status', '=', type.unit === 'DAY' ? 'WAITING' : 'SCHEDULED');
  const rows = await db
    .selectFrom(open.as('b'))
    .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .leftJoin('jobs as j', (join) =>
      join.onRef('j.booking_id', '=', 'b.id').on('j.status', '<>', 'CALLED_OFF'),
    )
    .select(['b.token_no', 'b.asked_at', 'b.turn', 'b.wanted_from', 'j.planned_start'])
    .select(['f.name as farmer', 'v.name as village'])
    .where((eb) =>
      eb.or([eb('b.status', '=', 'WAITING'), eb('j.planned_end', '>', sql<Date>`app_now()`)]),
    )
    .orderBy('j.planned_start')
    .orderBy('b.asked_at')
    .orderBy('b.id')
    .execute();
  return { types, type, rows };
}
