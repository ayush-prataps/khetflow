import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { MachineType } from '@shared/labels.ts';
import { addDays, atHour, DAY_STARTS, dayOf, DAYS_SHOWN, PLAN_AHEAD_DAYS } from '@shared/plan.ts';
import type { planChange } from '@shared/schemas.ts';
import { now, today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';
import { planWork, type Calendar, type Work } from './planner.ts';

export type PlanChange = z.output<typeof planChange>;

const MINUTE = 60_000;
/** Nobody can reach a field the minute the plan is saved. */
const NOTICE_MINUTES = 60;
const SHORTEST_JOB = 30;
/** How long a plan on screen can still be saved as it is. */
const PREVIEW_MINUTES = 15;
const REASONS = { QUEUE: 'Planned again', RAIN: 'Rain', LEAVE: 'Operator away' };

const roundUp = (value: number, step: number) => Math.ceil(value / step) * step;

/** One plan is worked out and saved at a time, so two people never plan over each other. */
export const lockPlan = (tx: Db) =>
  sql`SELECT pg_advisory_xact_lock(hashtext('khetflow plan'))`.execute(tx);

/** Shows what would happen. Saves nothing. */
export async function previewPlan(change: PlanChange) {
  const asOf = now();
  const { operator, moves, sameTime, version } = await workOut(db, change, asOf);
  return { operator, moves, sameTime, version };
}

/** Saves exactly the plan that was shown, or refuses if anything has changed since. */
export async function savePlan(user: CurrentUser, change: PlanChange, version: string) {
  const asOf = new Date(Number(version.split('-')[0]));
  const age = now().getTime() - asOf.getTime();
  if (age < 0 || age > PREVIEW_MINUTES * MINUTE) throw outOfDate();
  return planAsOf(user, change, asOf, version);
}

/** Works out and saves a plan as things stood at a moment. */
export const planAsOf = (user: CurrentUser, change: PlanChange, asOf: Date, version?: string) =>
  db.transaction().execute(async (tx) => {
    await lockPlan(tx);
    const plan = await workOut(tx, change, asOf);
    if (version && plan.version !== version) throw outOfDate();
    await store(tx, user, change, plan);
    return { moves: plan.moves, sameTime: plan.sameTime };
  });

const outOfDate = () =>
  new AppError(409, 'Something changed since this plan was made. Please look at the new one.', {
    code: 'PLAN_CHANGED',
  });

const withoutTime = (tx: Db) =>
  tx
    .selectFrom('bookings as b')
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .where('b.status', '=', 'WAITING')
    .where('r.minutes_per_acre', 'is not', null);
/** Bookings wanted after this day are too far away to be given a time yet. */
export const lastDayToPlan = () => addDays(today(), PLAN_AHEAD_DAYS);

/** How many bookings need a time now, and how many get theirs on a later day. */
export async function countWithoutTime() {
  const due = sql<boolean>`b.wanted_from <= ${lastDayToPlan()}`;
  return withoutTime(db)
    .select((eb) => [
      eb.fn.countAll<number>().filterWhere(due).as('now'),
      eb.fn.countAll<number>().filterWhere(eb.not(due)).as('later'),
    ])
    .executeTakeFirstOrThrow();
}

/** Jobs that must find a new time because of this change, or the whole waiting list. */
async function workToPlan(tx: Db, change: PlanChange, asOf: Date) {
  let ids: number[];
  if (change.kind === 'QUEUE') {
    const due = withoutTime(tx).where('b.wanted_from', '<=', lastDayToPlan());
    ids = (await due.select('b.id').execute()).map((row) => row.id);
  } else {
    // Jobs already under way are left alone.
    const from = new Date(Math.max(+atHour(change.from, 0), +asOf));
    let jobs = tx
      .selectFrom('jobs as j')
      .select('j.booking_id')
      .where('j.status', '=', 'PLANNED')
      .where('j.planned_start', '>=', from);
    if (change.kind === 'LEAVE')
      jobs = jobs
        .innerJoin('calendar_blocks as c', 'c.job_id', 'j.id')
        .where('c.operator_id', '=', change.operatorId)
        .where('j.planned_start', '<', atHour(addDays(change.to, 1), 0));
    ids = (await jobs.execute()).map((row) => row.booking_id);
  }
  if (!ids.length) return [];
  const [rows, needs] = await Promise.all([
    tx
      .selectFrom('bookings as b')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('fields as x', 'x.id', 'b.field_id')
      .innerJoin('villages as v', 'v.id', 'x.village_id')
      .leftJoin('jobs as j', (join) =>
        join.onRef('j.booking_id', '=', 'b.id').on('j.status', '=', 'PLANNED'),
      )
      .select(['b.id', 'b.token_no', 'b.rental_type_id', 'b.wanted_from', 'b.wanted_to'])
      .select(['f.name as farmer', 'f.phone', 'x.village_id', 'v.name as village'])
      .select(['r.name as rental', 'j.id as job_id', 'j.planned_start', 'j.planned_end'])
      .select(sql<number>`b.acres * r.minutes_per_acre`.as('minutes'))
      .where('b.id', 'in', ids)
      .orderBy('b.asked_at')
      .orderBy('b.id')
      .execute(),
    tx.selectFrom('rental_type_machines').selectAll().execute(),
  ]);
  return rows.map((row) => ({
    ...row,
    minutes: Math.max(SHORTEST_JOB, roundUp(row.minutes, 15)),
    needs: needs
      .filter((need) => need.rental_type_id === row.rental_type_id)
      .map((need) => need.machine_type as MachineType),
  }));
}

/** Works out the new plan for a change, without saving anything. */
async function workOut(tx: Db, change: PlanChange, asOf: Date) {
  if (change.kind !== 'QUEUE' && change.from < dayOf(asOf))
    throw invalid({ from: 'This day has already passed' });
  const [work, machines, operators, blocks, drives] = await Promise.all([
    workToPlan(tx, change, asOf),
    tx
      .selectFrom('machines')
      .select(['id', 'code', 'type'])
      .where('active', '=', true)
      .orderBy('id')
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
      .select(['c.machine_id', 'c.operator_id', 'c.reason', 'c.job_id', 'c.starts_at', 'c.ends_at'])
      .select(['x.village_id', 'j.booking_id', 'j.status'])
      .where('c.ends_at', '>', atHour(dayOf(asOf), 0))
      .orderBy('c.id')
      .execute(),
    driveTimes(tx),
  ]);
  const operator =
    change.kind === 'LEAVE' ? operators.find((one) => one.id === change.operatorId) : undefined;
  if (change.kind === 'LEAVE' && !operator) throw notFound('operator');

  // Take away what is moving. New news about rain replaces older news from that day on.
  const moving = new Set(work.map((one) => one.job_id));
  const staying = blocks
    .filter((block) => block.job_id === null || !moving.has(block.job_id))
    .map((block) =>
      change.kind === 'RAIN' && block.reason === 'RAIN' && block.ends_at > atHour(change.from, 0)
        ? { ...block, ends_at: atHour(change.from, 0) }
        : // Still at work after its time was up: nobody knows when it ends, so not today.
          block.status === 'STARTED' && block.ends_at < asOf
          ? { ...block, ends_at: atHour(dayOf(asOf), 24) }
          : block,
    )
    .filter((block) => block.ends_at > block.starts_at);
  const blocksOf = (key: 'machine_id' | 'operator_id', id: number) =>
    staying
      .filter((block) => block[key] === id)
      .map((block) => ({
        from: +block.starts_at,
        to: +block.ends_at,
        village: block.village_id,
        bookingId: block.booking_id,
      }));
  const calendar: Calendar = {
    machines: machines.map(({ id, type }) => ({
      id,
      type: type as MachineType,
      blocks: blocksOf('machine_id', id),
    })),
    operators: operators.map(({ id }) => ({ id, blocks: blocksOf('operator_id', id) })),
    driveMinutes: (from, to) => drives.get(`${from}-${to}`)!,
  };

  // Rain holds every machine, leave holds one operator. A job under way is allowed to finish.
  const closed: { machineId?: number; operatorId?: number; from: Date; to: Date }[] = [];
  if (change.kind !== 'QUEUE') {
    const starts = Math.max(+atHour(change.from, 0), +asOf);
    const ends =
      change.kind === 'RAIN' ? +atHour(change.until, 0) : +atHour(addDays(change.to, 1), 0);
    const held =
      change.kind === 'RAIN'
        ? calendar.machines
        : calendar.operators.filter((one) => one.id === change.operatorId);
    for (const one of held) {
      if (
        one.blocks.some((block) => block.village === null && block.from < ends && block.to > starts)
      )
        throw invalid({ from: `${operator?.name} is already away on one of these days` });
      const from = Math.max(starts, ...one.blocks.filter((b) => b.from < ends).map((b) => b.to));
      if (from >= ends) continue;
      one.blocks.push({ from, to: ends, village: null, bookingId: null });
      const who = change.kind === 'RAIN' ? { machineId: one.id } : { operatorId: one.id };
      closed.push({ ...who, from: new Date(from), to: new Date(ends) });
    }
  }

  const soonest = roundUp(+asOf + NOTICE_MINUTES * MINUTE, 15 * MINUTE);
  const queue: Work[] = work.map((one) => ({
    bookingId: one.id,
    village: one.village_id,
    minutes: one.minutes,
    needs: one.needs,
    // A new plan never makes anyone earlier than the time they were already promised.
    earliest: new Date(
      Math.max(soonest, +(one.planned_start ?? atHour(one.wanted_from, DAY_STARTS))),
    ),
    keepTime: change.kind === 'LEAVE' ? one.planned_start! : undefined,
    keepMachines: blocks
      .filter((block) => block.job_id !== null && block.job_id === one.job_id && block.machine_id)
      .map((block) => block.machine_id!),
  }));
  const places = planWork(queue, calendar);

  const placed = work.map((one) => ({ work: one, place: places.get(one.id) ?? null }));
  const all = placed.map(({ work: one, place }) => ({
    bookingId: one.id,
    token: one.token_no,
    farmer: one.farmer,
    phone: one.phone,
    village: one.village,
    rental: one.rental,
    wantedTo: one.wanted_to,
    before: one.planned_start,
    after: place && {
      start: place.start,
      end: place.end,
      machines: place.machineIds.map((id) => machines.find((m) => m.id === id)!.code),
      operator: operators.find((o) => o.id === place.operatorId)!.name,
    },
    /** Later than the last day the farmer said would work. */
    late: !!place && dayOf(place.start) > one.wanted_to,
  }));
  const isSameTime = (move: (typeof all)[number]) =>
    !!move.before && !!move.after && +move.before === +move.after.start;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([all, closed]))
    .digest('hex');
  return {
    operator: operator?.name,
    placed,
    closed,
    moves: all.filter((move) => !isSameTime(move)),
    sameTime: all.filter(isSameTime).length,
    version: `${asOf.getTime()}-${fingerprint}`,
  };
}

/** Puts a worked-out plan in the calendar. The database has the last word on every row. */
async function store(
  tx: Db,
  user: CurrentUser,
  change: PlanChange,
  { placed, closed }: Awaited<ReturnType<typeof workOut>>,
) {
  const oldJobs = placed.flatMap(({ work }) => work.job_id ?? []);
  if (oldJobs.length)
    await tx.deleteFrom('calendar_blocks').where('job_id', 'in', oldJobs).execute();
  if (change.kind === 'RAIN') await cut(tx, 'RAIN', change.from);
  if (closed.length)
    await tx
      .insertInto('calendar_blocks')
      .values(
        closed.map((block) => ({
          machine_id: block.machineId ?? null,
          operator_id: block.operatorId ?? null,
          reason: change.kind,
          starts_at: block.from,
          ends_at: block.to,
        })),
      )
      .execute();
  if (change.kind === 'LEAVE')
    await logActivity(
      tx,
      user.id,
      'Marked away',
      'operator',
      change.operatorId,
      `${change.from} to ${change.to}`,
    );

  for (const { work, place } of placed) {
    const sameTime = place && work.planned_start && +place.start === +work.planned_start;
    if (work.job_id && !sameTime) await callOff(tx, work.job_id, REASONS[change.kind]);
    if (place) {
      const jobId = sameTime
        ? work.job_id!
        : (
            await tx
              .insertInto('jobs')
              .values({
                booking_id: work.id,
                planned_start: place.start,
                planned_end: place.end,
                created_by: user.id,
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
    }
    await tx
      .updateTable('bookings')
      .set({ status: place ? 'SCHEDULED' : 'WAITING' })
      .where('id', '=', work.id)
      .execute();
  }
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

/** Ends rain or leave from the start of a day. Earlier days stay as they were. */
async function cut(tx: Db, reason: 'RAIN' | 'LEAVE', day: string, operatorId?: number) {
  const from = atHour(day, 0);
  const mine = operatorId ? sql<boolean>`operator_id = ${operatorId}` : sql<boolean>`true`;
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
    await lockPlan(tx);
    await cut(tx, 'RAIN', day);
  });

export const endLeave = (user: CurrentUser, operatorId: number, day: string) =>
  db.transaction().execute(async (tx) => {
    await lockPlan(tx);
    await cut(tx, 'LEAVE', day, operatorId);
    await logActivity(tx, user.id, 'Marked back', 'operator', operatorId, `from ${day}`);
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

/** Weeks are counted from today, so the days on screen stay put when another one is chosen. */
const weekWith = (day: string) => {
  const daysAway = (Date.parse(day) - Date.parse(today())) / 86_400_000;
  return addDays(today(), Math.floor(daysAway / DAYS_SHOWN) * DAYS_SHOWN);
};

/** One day of every machine and operator, side by side. */
export async function planDay(day: string) {
  const [machines, operators, blocks, days, needTime] = await Promise.all([
    db
      .selectFrom('machines')
      .select(['id', 'code', 'name', 'type'])
      .where('active', '=', true)
      .orderBy('id')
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
      .select(['b.token_no', 'b.acres', 'b.farmer_id', 'r.name as rental', 'j.status'])
      .select(['f.name as farmer', 'f.phone', 'x.name as field', 'v.name as village'])
      .select(
        // Drive from the job before it on the same day, by the same machine or operator.
        sql<number>`coalesce(CASE WHEN c.reason = 'JOB' THEN drive_minutes(
          lag(CASE WHEN c.reason = 'JOB' THEN x.village_id END)
            OVER (PARTITION BY c.machine_id, c.operator_id ORDER BY c.starts_at), x.village_id) END, 0)`.as(
          'driveMinutes',
        ),
      )
      .where('c.starts_at', '<', atHour(addDays(day, 1), 0))
      .where('c.ends_at', '>', atHour(day, 0))
      .orderBy('c.starts_at')
      .execute(),
    daysFrom(weekWith(day)),
    countWithoutTime(),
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
    needTime: needTime.now,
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
