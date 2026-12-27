import { sql } from 'kysely';
import type { z } from 'zod';
import type { MachineType } from '@shared/labels.ts';
import {
  addDays,
  atHour,
  CALENDAR_DAYS,
  DAY_ENDS,
  DAY_STARTS,
  dayOf,
  DAYS_SHOWN,
  MOVE_WITHIN_DAYS,
} from '@shared/days.ts';
import { jobMinutes } from '@shared/job.ts';
import type { awayInput, rainInput } from '@shared/schemas.ts';
import { now } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { invalid, notFound } from '../errors.ts';
import { calledOff, moved } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import { staffId, type CurrentUser } from './login.ts';
import {
  busyAndFree,
  findPlace,
  placeAt,
  placeBetween,
  takePlace,
  type Calendar,
  type Place,
  type Work,
} from './finder.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';
import { overdue } from './service.ts';

/** Time that is lost: to rain, to an operator who is away, or to a broken machine. */
export type Closure =
  | ({ kind: 'RAIN' } & z.output<typeof rainInput>)
  | ({ kind: 'LEAVE' } & z.output<typeof awayInput>)
  | { kind: 'REPAIR'; machineId: number; readyOn: string };

const MINUTE = 60_000;
/** Nobody can reach a field the minute it is booked. */
const NOTICE_MINUTES = 60;
/** A time on screen can still be taken for this long after it was shown. */
const STILL_TAKEN_MINUTES = 30;
const REASONS = { RAIN: 'Rain', LEAVE: 'Operator away', REPAIR: 'Machine broke down' };

const roundUp = (value: number, step: number) => Math.ceil(value / step) * step;
const soonest = (asOf: Date) => new Date(roundUp(+asOf + NOTICE_MINUTES * MINUTE, 15 * MINUTE));
const later = (a: Date, b: Date) => (a > b ? a : b);

/** One change is made to the calendar at a time, so two people never book over each other. */
export const lockCalendar = (tx: Db) =>
  sql`SELECT pg_advisory_xact_lock(hashtext('khetflow calendar'))`.execute(tx);

/** Every machine and operator, with what already keeps them busy. */
async function readCalendar(tx: Db, asOf: Date) {
  const endOfToday = atHour(dayOf(asOf), 24);
  const [machines, operators, blocks, broken, drives] = await Promise.all([
    tx
      .selectFrom('machines as m')
      .select(['m.id', 'm.code', 'm.type', overdue.as('overdue')])
      .where('m.active', '=', true)
      .orderBy('m.id')
      .execute(),
    tx
      .selectFrom('users')
      .select(['id', 'name'])
      .where('role', '=', 'OPERATOR')
      .where('active', '=', true)
      .orderBy('id')
      .execute(),
    tx
      .selectFrom('calendar_blocks as c')
      .leftJoin('jobs as j', 'j.id', 'c.job_id')
      .leftJoin('bookings as b', 'b.id', 'j.booking_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .select(['c.machine_id', 'c.operator_id', 'c.starts_at', 'c.ends_at'])
      .select(['x.village_id', 'j.booking_id', 'j.status'])
      .where('c.ends_at', '>', atHour(dayOf(asOf), 0))
      .orderBy('c.id')
      .execute(),
    // Not repaired by the day it was promised, so nobody may count on it today.
    tx
      .selectFrom('breakdowns')
      .select('machine_id')
      .where('fixed_at', 'is', null)
      .where('ready_on', '<=', dayOf(asOf))
      .execute(),
    driveTimes(tx),
  ]);
  const blocksOf = (key: 'machine_id' | 'operator_id', id: number) =>
    blocks
      .filter((block) => block[key] === id)
      .map((block) => ({
        from: +block.starts_at,
        // Still at work after its time was up: nobody knows when it ends, so not today.
        to: +(block.status === 'STARTED' && block.ends_at < asOf ? endOfToday : block.ends_at),
        village: block.village_id,
        bookingId: block.booking_id,
      }));
  const calendar: Calendar = {
    machines: machines.map(({ id, type, overdue }) => ({
      id,
      type: type as MachineType,
      overdue,
      blocks: [
        ...blocksOf('machine_id', id),
        ...(broken.some((one) => one.machine_id === id)
          ? [{ from: +asOf, to: +endOfToday, village: null, bookingId: null }]
          : []),
      ],
    })),
    operators: operators.map(({ id }) => ({ id, blocks: blocksOf('operator_id', id) })),
    driveMinutes: (from, to) => drives.get(`${from}-${to}`)!,
  };
  return {
    calendar,
    /** Who comes, in words. */
    names: (place: Place) => ({
      start: place.start,
      end: place.end,
      machines: place.machineIds.map((id) => machines.find((one) => one.id === id)!.code),
      operator: operators.find((one) => one.id === place.operatorId)!.name,
    }),
  };
}

/**
 * The first free time on each of the next days, for someone to choose from.
 * Whoever books first chooses first, and nobody already booked is ever moved for it.
 */
export async function timesToChoose(ask: {
  rentalTypeId: number;
  villageId: number;
  acres: number;
  from: string;
}) {
  const asOf = now();
  const first = ask.from < dayOf(asOf) ? dayOf(asOf) : ask.from;
  const [rental, needs, { calendar, names }, days] = await Promise.all([
    db
      .selectFrom('rental_types')
      .select('minutes_per_acre')
      .where('id', '=', ask.rentalTypeId)
      .executeTakeFirst(),
    machinesNeeded(db),
    readCalendar(db, asOf),
    daysFrom(first),
  ]);
  if (!rental?.minutes_per_acre) throw notFound('machine');
  const work = {
    bookingId: 0,
    village: ask.villageId,
    minutes: jobMinutes(ask.acres, rental.minutes_per_acre),
    needs: needs.get(ask.rentalTypeId) ?? [],
  };
  return days.map(({ day, rain }) => {
    const earliest = later(soonest(asOf), atHour(day, DAY_STARTS));
    const place = findPlace({ ...work, earliest, lastDay: day }, calendar);
    return { day, rain, free: place && names(place) };
  });
}

/**
 * What a farmer sees while choosing a time, and again if it is taken: that whole day as it
 * really is, and the next free time. No names, only busy and free.
 */
export async function dayPlan(
  tx: Db,
  ask: { rentalTypeId: number; villageId: number; minutes: number; start: Date },
) {
  const asOf = now();
  const day = dayOf(ask.start);
  const needs = await machinesNeeded(tx);
  const { calendar } = await readCalendar(tx, asOf);
  const work: Work = {
    bookingId: 0,
    village: ask.villageId,
    minutes: ask.minutes,
    needs: needs.get(ask.rentalTypeId) ?? [],
    earliest: soonest(asOf),
    lastDay: addDays(day, DAYS_SHOWN - 1),
  };
  const rain = await tx
    .selectFrom('calendar_blocks')
    .select('id')
    .where('reason', '=', 'RAIN')
    .where('starts_at', '<', atHour(day, DAY_ENDS))
    .where('ends_at', '>', atHour(day, DAY_STARTS))
    .executeTakeFirst();
  const next = findPlace({ ...work, earliest: later(work.earliest, ask.start) }, calendar);
  return {
    day,
    rain: !!rain,
    hours: busyAndFree(day, work, calendar),
    next: next && next.start,
  };
}

async function machinesNeeded(tx: Db) {
  const rows = await tx.selectFrom('rental_type_machines').selectAll().execute();
  return new Map(
    rows.map(({ rental_type_id }) => [
      rental_type_id,
      rows
        .filter((row) => row.rental_type_id === rental_type_id)
        .map((row) => row.machine_type as MachineType),
    ]),
  );
}

/** Bookings that need a time, in the order people asked. */
async function workFor(tx: Db, bookingIds: number[]) {
  if (!bookingIds.length) return [];
  const [rows, needs] = await Promise.all([
    tx
      .selectFrom('bookings as b')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('fields as x', 'x.id', 'b.field_id')
      .innerJoin('villages as v', 'v.id', 'x.village_id')
      .select(['b.id', 'b.token_no', 'b.farmer_id', 'b.rental_type_id', 'b.acres'])
      .select(['f.name as farmer', 'f.phone', 'x.village_id', 'v.name as village'])
      .select(['r.name as rental', 'r.code', 'r.minutes_per_acre'])
      .where('b.id', 'in', bookingIds)
      .orderBy('b.asked_at')
      .orderBy('b.id')
      .execute(),
    machinesNeeded(tx),
  ]);
  return rows.map((row) => ({
    ...row,
    bookingId: row.id,
    minutes: jobMinutes(row.acres!, row.minutes_per_acre!),
    needs: needs.get(row.rental_type_id) ?? [],
  }));
}

/**
 * Gives new bookings their time. With a chosen start it is that time or none, and with
 * an end as well, the first free time between the two.
 * Otherwise each gets the first free time from the day on, in the order people asked.
 */
export async function giveTimes(
  tx: Db,
  user: CurrentUser,
  bookingIds: number[],
  ask: { from: string; days: number; start?: Date; end?: Date },
) {
  const asOf = now();
  const [work, { calendar, names }] = [await workFor(tx, bookingIds), await readCalendar(tx, asOf)];
  const times = new Map<number, ReturnType<typeof names> | null>();
  for (const one of work) {
    const wanted: Work = {
      ...one,
      village: one.village_id,
      earliest: later(soonest(asOf), atHour(ask.from, DAY_STARTS)),
      lastDay: addDays(ask.from, ask.days - 1),
    };
    const inTime = ask.start && +ask.start >= +asOf + STILL_TAKEN_MINUTES * MINUTE;
    const place =
      ask.start && ask.end
        ? placeBetween(later(ask.start, soonest(asOf)), ask.end, wanted, calendar)
        : ask.start
          ? inTime
            ? placeAt(ask.start, wanted, calendar)
            : null
          : findPlace(wanted, calendar);
    if (place) {
      takePlace(wanted, place, calendar);
      await saveTime(tx, user, one.id, place);
    }
    times.set(one.id, place && names(place));
  }
  return times;
}

/** Puts one promise in the calendar. The database has the last word on every row. */
async function saveTime(
  tx: Db,
  user: CurrentUser,
  bookingId: number,
  place: Place,
  sameJobId?: number,
) {
  const jobId =
    sameJobId ??
    (
      await tx
        .insertInto('jobs')
        .values({
          booking_id: bookingId,
          planned_start: place.start,
          planned_end: place.end,
          created_by: staffId(user),
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  const held = { reason: 'JOB', job_id: jobId, starts_at: place.start, ends_at: place.end };
  await tx
    .insertInto('calendar_blocks')
    .values([
      ...place.machineIds.map((machine_id) => ({ ...held, machine_id })),
      { ...held, operator_id: place.operatorId },
    ])
    .execute();
  await tx
    .updateTable('bookings')
    .set({ status: 'SCHEDULED' })
    .where('id', '=', bookingId)
    .execute();
}

/** Closes time in the calendar and tells every farmer whose job had to move. */
export async function closeAndMove(user: CurrentUser, closure: Closure, asOf = now()) {
  const result = await db.transaction().execute((tx) => closeTime(tx, user, closure, { asOf }));
  await sendWaitingMessages();
  return result;
}

/**
 * Rain, an absent operator or a broken machine. Only the jobs inside the lost time move:
 * at the same time with another machine or operator if one is free, or else to the next free time
 * within a week. If there is none, the booking is cancelled and the farmer is told.
 * Nobody else's time changes.
 */
export async function closeTime(
  tx: Db,
  user: CurrentUser,
  closure: Closure,
  { asOf = now(), alsoJobId }: { asOf?: Date; alsoJobId?: number } = {},
) {
  await lockCalendar(tx);
  const today = dayOf(asOf);
  const from = closure.kind === 'REPAIR' ? today : closure.from;
  if (from < today) throw invalid({ from: 'This day has already passed' });
  const starts = later(atHour(from, 0), asOf);
  const ends =
    closure.kind === 'RAIN'
      ? atHour(closure.until, 0)
      : closure.kind === 'LEAVE'
        ? atHour(addDays(closure.to, 1), 0)
        : later(atHour(closure.readyOn, 0), atHour(addDays(today, 1), 0));

  // Newer news about the same thing replaces the older.
  if (closure.kind === 'RAIN') await cut(tx, 'RAIN', atHour(from, 0));
  if (closure.kind === 'REPAIR') await cut(tx, 'REPAIR', asOf, { machine: closure.machineId });

  const held =
    closure.kind === 'LEAVE'
      ? [{ machine_id: null, operator_id: closure.operatorId }]
      : closure.kind === 'REPAIR'
        ? [{ machine_id: closure.machineId, operator_id: null }]
        : (await tx.selectFrom('machines').select('id').where('active', '=', true).execute()).map(
            ({ id }) => ({ machine_id: id, operator_id: null }),
          );
  if (closure.kind === 'LEAVE') await checkAway(tx, closure.operatorId, starts, ends);

  const jobs = await jobsInside(tx, held, starts, ends, alsoJobId);
  const jobIds = jobs.map((job) => job.id);
  if (jobIds.length) await tx.deleteFrom('calendar_blocks').where('job_id', 'in', jobIds).execute();
  for (const who of held) await closeGaps(tx, who, closure.kind, starts, ends);
  if (closure.kind === 'LEAVE')
    await logActivity(
      tx,
      staffId(user),
      'Marked away',
      'operator',
      closure.operatorId,
      `${closure.from} to ${closure.to}`,
    );

  const { calendar, names } = await readCalendar(tx, asOf);
  const work = await workFor(
    tx,
    jobs.map((job) => job.booking_id),
  );
  const results = [];
  for (const one of work) {
    const job = jobs.find((old) => old.booking_id === one.id)!;
    const wanted: Work = {
      ...one,
      village: one.village_id,
      earliest: later(soonest(asOf), job.planned_start),
      lastDay: addDays(dayOf(job.planned_start), MOVE_WITHIN_DAYS),
      keepTime: job.planned_start >= soonest(asOf) ? job.planned_start : undefined,
      keepMachines: job.machineIds,
    };
    const place = findPlace(wanted, calendar);
    const sameTime = !!place && +place.start === +job.planned_start;
    if (!sameTime) await callOff(tx, job.id, REASONS[closure.kind]);
    if (place) {
      takePlace(wanted, place, calendar);
      await saveTime(tx, user, one.id, place, sameTime ? job.id : undefined);
    } else {
      await tx
        .updateTable('bookings')
        .set({
          status: 'CANCELLED',
          cancelled_reason: `${REASONS[closure.kind]}, no free time within ${MOVE_WITHIN_DAYS} days`,
        })
        .where('id', '=', one.id)
        .execute();
    }
    results.push({
      bookingId: one.id,
      token: one.token_no,
      farmerId: one.farmer_id,
      farmer: one.farmer,
      phone: one.phone,
      village: one.village,
      rental: one.rental,
      code: one.code,
      before: job.planned_start,
      after: place && names(place),
      sameTime,
    });
  }
  const changed = results.filter((one) => !one.sameTime);
  await saveMessages(
    tx,
    changed.map((one) => ({
      toPhone: one.phone,
      kind: one.after ? 'MOVED' : 'CALLED_OFF',
      body: one.after
        ? moved({ ...one, why: closure.kind, start: one.after.start })
        : calledOff({ ...one, why: closure.kind }),
      farmerId: one.farmerId,
      bookingId: one.bookingId,
    })),
  );
  return {
    moved: changed.filter((one) => one.after),
    cancelled: changed.filter((one) => !one.after),
    /** Kept their time, because another machine or operator was free. */
    sameTime: results.length - changed.length,
  };
}

async function checkAway(tx: Db, operatorId: number, starts: Date, ends: Date) {
  const operator = await tx
    .selectFrom('users')
    .select('name')
    .where('id', '=', operatorId)
    .where('role', '=', 'OPERATOR')
    .where('active', '=', true)
    .executeTakeFirst();
  if (!operator) throw notFound('operator');
  const already = await tx
    .selectFrom('calendar_blocks')
    .select('id')
    .where('reason', '=', 'LEAVE')
    .where('operator_id', '=', operatorId)
    .where('starts_at', '<', ends)
    .where('ends_at', '>', starts)
    .executeTakeFirst();
  if (already) throw invalid({ from: `${operator.name} is already away on one of these days` });
}

type Holder = { machine_id: number | null; operator_id: number | null };
const isHeldBy = ({ machine_id, operator_id }: Holder) =>
  machine_id
    ? sql<boolean>`c.machine_id = ${machine_id}`
    : sql<boolean>`c.operator_id = ${operator_id}`;

/** Jobs not started yet that fall in the lost time. A job under way is allowed to finish. */
async function jobsInside(tx: Db, held: Holder[], starts: Date, ends: Date, alsoJobId?: number) {
  const rows = await tx
    .selectFrom('jobs as j')
    .innerJoin('calendar_blocks as c', 'c.job_id', 'j.id')
    .select(['j.id', 'j.booking_id', 'j.planned_start'])
    .distinct()
    .where((eb) =>
      eb.or([
        eb.and([
          eb('j.status', '=', 'PLANNED'),
          eb('j.planned_start', '<', ends),
          eb('j.planned_end', '>', starts),
          eb.or(held.map(isHeldBy)),
        ]),
        eb('j.id', '=', alsoJobId ?? 0),
      ]),
    )
    .execute();
  if (!rows.length) return [];
  const machines = await tx
    .selectFrom('calendar_blocks')
    .select(['job_id', 'machine_id'])
    .where('machine_id', 'is not', null)
    .where(
      'job_id',
      'in',
      rows.map((row) => row.id),
    )
    .execute();
  return rows.map((row) => ({
    ...row,
    machineIds: machines.filter((one) => one.job_id === row.id).map((one) => one.machine_id!),
  }));
}

/** Marks the lost time, around whatever is still in the calendar, such as a job under way. */
async function closeGaps(tx: Db, who: Holder, reason: Closure['kind'], starts: Date, ends: Date) {
  const busy = await tx
    .selectFrom('calendar_blocks as c')
    .select(['c.starts_at', 'c.ends_at'])
    .where(isHeldBy(who))
    .where('c.starts_at', '<', ends)
    .where('c.ends_at', '>', starts)
    .orderBy('c.starts_at')
    .execute();
  const gaps: { starts_at: Date; ends_at: Date }[] = [];
  let since = starts;
  for (const block of [...busy, { starts_at: ends, ends_at: ends }]) {
    if (block.starts_at > since) gaps.push({ starts_at: since, ends_at: block.starts_at });
    since = later(since, block.ends_at);
  }
  if (gaps.length)
    await tx
      .insertInto('calendar_blocks')
      .values(gaps.map((gap) => ({ ...who, reason, ...gap })))
      .execute();
}

const callOff = (tx: Db, jobId: number, reason: string) =>
  tx
    .updateTable('jobs')
    .set({ status: 'CALLED_OFF', called_off_reason: reason })
    .where('id', '=', jobId)
    .execute();

/** Gives back the time of a cancelled booking. */
export async function dropJob(tx: Db, bookingId: number, reason: string) {
  const job = await tx
    .selectFrom('jobs')
    .select('id')
    .where('booking_id', '=', bookingId)
    .where('status', '=', 'PLANNED')
    .executeTakeFirst();
  if (!job) return;
  await tx.deleteFrom('calendar_blocks').where('job_id', '=', job.id).execute();
  await callOff(tx, job.id, reason);
}

/** Gives back closed time from a moment on. What is already past stays as it was. */
export async function cut(
  tx: Db,
  reason: Closure['kind'],
  from: Date,
  who: { machine?: number; operator?: number } = {},
) {
  const mine = who.operator
    ? sql<boolean>`operator_id = ${who.operator}`
    : who.machine
      ? sql<boolean>`machine_id = ${who.machine}`
      : sql<boolean>`true`;
  await tx
    .deleteFrom('calendar_blocks')
    .where('reason', '=', reason)
    .where('starts_at', '>=', from)
    .where(mine)
    .execute();
  await tx
    .updateTable('calendar_blocks')
    .set({ ends_at: from })
    .where('reason', '=', reason)
    .where('ends_at', '>', from)
    .where(mine)
    .execute();
}

/** The fields are dry sooner than expected. Jobs already moved keep their new times. */
export const endRain = (day: string) =>
  db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const from = later(atHour(day, 0), now());
    await cut(tx, 'RAIN', from);
    // A machine that broke down in the meantime is still in repair.
    const broken = await tx
      .selectFrom('breakdowns')
      .select(['machine_id', 'ready_on'])
      .where('fixed_at', 'is', null)
      .execute();
    for (const { machine_id, ready_on } of broken)
      await closeGaps(tx, { machine_id, operator_id: null }, 'REPAIR', from, atHour(ready_on, 0));
  });

export const endLeave = (user: CurrentUser, operatorId: number, day: string) =>
  db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    await cut(tx, 'LEAVE', atHour(day, 0), { operator: operatorId });
    await logActivity(tx, staffId(user), 'Marked back', 'operator', operatorId, `from ${day}`);
  });

async function driveTimes(tx: Db) {
  const rows = await tx
    .selectFrom(['villages as a', 'villages as b'])
    .select(['a.id as from', 'b.id as to'])
    .select(sql<number>`drive_minutes(a.id, b.id)`.as('minutes'))
    .execute();
  return new Map(rows.map((row) => [`${row.from}-${row.to}`, row.minutes]));
}

/** How many jobs each day has, and whether rain stops work, for the days shown side by side. */
export async function daysFrom(first: string) {
  const from = atHour(first, 0);
  const to = atHour(addDays(first, DAYS_SHOWN), 0);
  const [jobs, rain] = await Promise.all([
    db
      .selectFrom('jobs')
      .select(['planned_start', 'status'])
      .where('status', '<>', 'CALLED_OFF')
      .where('planned_start', '>=', from)
      .where('planned_start', '<', to)
      .execute(),
    db
      .selectFrom('calendar_blocks')
      .select(['starts_at', 'ends_at'])
      .distinct()
      .where('reason', '=', 'RAIN')
      .where('starts_at', '<', to)
      .where('ends_at', '>', from)
      .execute(),
  ]);
  return Array.from({ length: DAYS_SHOWN }, (_, i) => {
    const day = addDays(first, i);
    const ofDay = jobs.filter((job) => dayOf(job.planned_start) === day);
    return {
      day,
      jobs: ofDay.length,
      working: ofDay.filter((job) => job.status === 'STARTED').length,
      finished: ofDay.filter((job) => job.status === 'HELD' || job.status === 'DONE').length,
      rain: rain.some(
        (block) => block.starts_at < atHour(day, 24) && block.ends_at > atHour(day, 0),
      ),
    };
  });
}

/** Three days of work from one day on, with who and what stands still in them. */
export async function calendarFrom(day: string) {
  const [machines, operators, blocks, days] = await Promise.all([
    db
      .selectFrom('machines as m')
      .select(['m.id', 'm.code', 'm.name', 'm.type', overdue.as('overdue')])
      .where('m.active', '=', true)
      // Tractors first, also those the owner adds later.
      .orderBy('m.type', 'desc')
      .orderBy('m.id')
      .execute(),
    db
      .selectFrom('users')
      .select(['id', 'name', 'phone'])
      .where('role', '=', 'OPERATOR')
      .where('active', '=', true)
      .orderBy('name')
      .execute(),
    db
      .selectFrom('calendar_blocks as c')
      .leftJoin('jobs as j', 'j.id', 'c.job_id')
      .leftJoin('bookings as b', 'b.id', 'j.booking_id')
      .leftJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .leftJoin('farmers as f', 'f.id', 'b.farmer_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .leftJoin('villages as v', 'v.id', 'x.village_id')
      .select(['c.id', 'c.machine_id', 'c.operator_id', 'c.reason', 'c.job_id'])
      .select(['c.starts_at as from', 'c.ends_at as to'])
      .select([
        'b.token_no',
        'b.acres',
        'b.farmer_id',
        'j.booking_id',
        'b.asked_at',
        'r.name as rental',
        'j.status',
      ])
      .select(['f.name as farmer', 'f.phone', 'x.name as field', 'v.name as village'])
      .select(
        // Drive from the job before it on the same day, by the same machine or operator.
        sql<number>`coalesce(CASE WHEN c.reason = 'JOB' THEN drive_minutes(
          lag(CASE WHEN c.reason = 'JOB' THEN x.village_id END)
            OVER (PARTITION BY c.machine_id, c.operator_id, (c.starts_at AT TIME ZONE 'Asia/Kolkata')::date
              ORDER BY c.starts_at), x.village_id) END, 0)`.as('driveMinutes'),
      )
      .where('c.starts_at', '<', atHour(addDays(day, CALENDAR_DAYS), 0))
      .where('c.ends_at', '>', atHour(day, 0))
      .orderBy('c.starts_at')
      .execute(),
    daysFrom(day),
  ]);
  const jobs = blocks.map(({ machine_id, operator_id, ...block }) => ({
    ...block,
    machineId: machine_id,
    operatorId: operator_id,
    machines: blocks
      .filter((other) => other.job_id !== null && other.job_id === block.job_id && other.machine_id)
      .map((other) => machines.find((one) => one.id === other.machine_id)?.code ?? ''),
    operator:
      operators.find(
        (one) =>
          one.id ===
          blocks.find(
            (other) => other.job_id !== null && other.job_id === block.job_id && other.operator_id,
          )?.operator_id,
      )?.name ?? null,
  }));
  return {
    day,
    days,
    machines: machines.map((one) => ({
      ...one,
      blocks: jobs.filter((block) => block.machineId === one.id),
    })),
    operators: operators.map((one) => ({
      ...one,
      blocks: jobs.filter((block) => block.operatorId === one.id),
    })),
  };
}
