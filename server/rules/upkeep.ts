import { sql } from 'kysely';
import type { z } from 'zod';
import { count, day, phoneNumber } from '@shared/format.ts';
import { DRIVEN, PROBLEMS, type MachineType } from '@shared/labels.ts';
import { addDays, dayOf } from '@shared/days.ts';
import type {
  boughtInput,
  breakdownInput,
  changeMachineInput,
  newMachineInput,
  partInput,
  repairInput,
  serviceInput,
} from '@shared/schemas.ts';
import { now, today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import { closeTime, cut, lockCalendar } from './calendar.ts';
import { takeMyJob } from './jobs.ts';
import type { CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';

const HOUR = 3_600_000;
const paise = (rupees: number) => Math.round(rupees * 100);
/** A usual gap between two services of an engine. */
const SERVICE_EVERY_HOURS = 250;
const PREFIX = { TRACTOR: 'TR', SEED_DRILL: 'SD', HARVESTER: 'HV', STRAW_REAPER: 'SR' };

/** Labour, repair shop and used parts of machine m since a moment. */
export const upkeepSince = (since: Date) => sql<number>`
  (SELECT coalesce(sum(s.labour_paise), 0) FROM service_records s
    WHERE s.machine_id = m.id AND s.done_at >= ${since})
  + (SELECT coalesce(sum(d.repair_shop_paise), 0) FROM breakdowns d
    WHERE d.machine_id = m.id AND d.fixed_at >= ${since})
  + (SELECT coalesce(sum(-p.quantity * p.price_paise), 0) FROM stock_moves p
    LEFT JOIN service_records s ON s.id = p.service_record_id
    LEFT JOIN breakdowns d ON d.id = p.breakdown_id
    WHERE coalesce(s.machine_id, d.machine_id) = m.id AND p.at >= ${since})`;

/** Every machine: working or broken, when its next service is due, and what repairs have cost. */
export async function machinesView() {
  const [machines, broken, ahead] = await Promise.all([
    db
      .selectFrom('machines as m')
      .select(['m.id', 'm.code', 'm.name', 'm.active', 'm.service_every_hours'])
      .select((eb) => eb.ref('m.type').$castTo<MachineType>().as('type'))
      .select([
        // The latest reading an operator or the mechanic wrote down.
        sql<number | null>`greatest(
          (SELECT max(coalesce(j.meter_end, j.meter_start)) FROM calendar_blocks c
            JOIN jobs j ON j.id = c.job_id WHERE c.machine_id = m.id),
          (SELECT max(s.meter_reading) FROM service_records s WHERE s.machine_id = m.id))`.as(
          'meter',
        ),
        sql<number | null>`(SELECT max(s.meter_reading) FROM service_records s
          WHERE s.machine_id = m.id)`.as('serviced_at_hours'),
        upkeepSince(new Date(0)).as('spent_paise'),
      ])
      .orderBy('m.type')
      .orderBy('m.id')
      .execute(),
    db
      .selectFrom('breakdowns as d')
      .innerJoin('users as u', 'u.id', 'd.reported_by')
      .leftJoin('jobs as j', 'j.id', 'd.job_id')
      .leftJoin('bookings as b', 'b.id', 'j.booking_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .leftJoin('villages as v', 'v.id', 'x.village_id')
      .select(['d.id', 'd.machine_id', 'd.problem', 'd.reported_at', 'd.ready_on'])
      .select(['u.name as reported_by', 'u.phone', 'v.name as village'])
      .where('d.fixed_at', 'is', null)
      .orderBy('d.reported_at')
      .execute(),
    db
      .selectFrom('calendar_blocks as c')
      .innerJoin('jobs as j', 'j.id', 'c.job_id')
      .select(['c.machine_id', 'c.starts_at', 'c.ends_at'])
      .where('j.status', 'in', ['PLANNED', 'STARTED'])
      .where('c.machine_id', 'is not', null)
      .orderBy('c.starts_at')
      .execute(),
  ]);
  return machines.map((machine) => {
    const jobs = ahead.filter((job) => job.machine_id === machine.id);
    return {
      ...machine,
      jobsAhead: jobs.length,
      breakdown: broken.find((one) => one.machine_id === machine.id) ?? null,
      service: serviceOf(machine, jobs),
    };
  });
}

/** Hours left until the next service, and the day the booked jobs will use them up. */
function serviceOf(
  machine: {
    service_every_hours: number | null;
    meter: number | null;
    serviced_at_hours: number | null;
  },
  jobs: { starts_at: Date; ends_at: Date }[],
) {
  if (!machine.service_every_hours) return null;
  const meter = machine.meter ?? 0;
  const dueAt = (machine.serviced_at_hours ?? 0) + machine.service_every_hours;
  const hoursLeft = Math.round((dueAt - meter) * 10) / 10;
  let left = hoursLeft;
  const last = jobs.find((job) => (left -= (+job.ends_at - +job.starts_at) / HOUR) <= 0);
  return { dueAt, hoursLeft, dueOn: hoursLeft > 0 && last ? dayOf(last.starts_at) : null };
}

/**
 * A machine has stopped. The mechanic sees it at once, and only the jobs inside the repair time
 * move. Told twice, by the operator and by the office, it is still one breakdown.
 */
export async function reportBreakdown(
  user: CurrentUser,
  input: z.output<typeof breakdownInput>,
  jobId?: number,
) {
  const result = await db.transaction().execute(async (tx) => {
    const job = jobId ? await takeMyJob(tx, user, jobId) : undefined;
    await lockCalendar(tx);
    const machine = await tx
      .selectFrom('machines')
      .select(['id', 'code', 'name'])
      .where('id', '=', input.machineId)
      .where('active', '=', true)
      .executeTakeFirst();
    if (!machine) throw notFound('machine');
    if (job && !job.machines.some((one) => one.id === machine.id))
      throw new AppError(400, `${machine.code} is not on this job.`);
    const open = await tx
      .selectFrom('breakdowns')
      .select('id')
      .where('machine_id', '=', machine.id)
      .where('fixed_at', 'is', null)
      .executeTakeFirst();
    if (open) {
      if (job) return null;
      throw new AppError(409, `${machine.code} is already on the mechanic's list.`);
    }
    // Until the mechanic has looked, the rest of today is lost.
    const readyOn = addDays(today(), 1);
    const problem = PROBLEMS[input.problem] + (input.note ? `: ${input.note}` : '');
    await tx
      .insertInto('breakdowns')
      .values({
        machine_id: machine.id,
        job_id: jobId ?? null,
        problem,
        reported_by: user.id,
        reported_at: now(),
        ready_on: readyOn,
      })
      .execute();
    const mechanics = await tx
      .selectFrom('users')
      .select('phone')
      .where('role', '=', 'MECHANIC')
      .where('active', '=', true)
      .execute();
    await saveMessages(
      tx,
      mechanics.map(({ phone }) => ({
        toPhone: phone,
        kind: 'BREAKDOWN',
        body: `${machine.code} ${machine.name} broke down${job ? ` in ${job.village}` : ''}. ${problem}. Reported by ${user.name}.${job ? ` Farmer: ${job.farmer}, ${phoneNumber(job.phone)}.` : ''}`,
      })),
    );
    return closeTime(
      tx,
      user,
      { kind: 'REPAIR', machineId: machine.id, readyOn },
      { alsoJobId: job?.status === 'STARTED' && input.nothingDone ? jobId : undefined },
    );
  });
  await sendWaitingMessages();
  return result;
}

const openBreakdown = async (tx: Db, id: number) => {
  await lockCalendar(tx);
  const breakdown = await tx
    .selectFrom('breakdowns')
    .select(['id', 'machine_id'])
    .where('id', '=', id)
    .where('fixed_at', 'is', null)
    .executeTakeFirst();
  if (!breakdown) throw new AppError(409, 'This machine is already repaired.');
  return breakdown;
};

/** The mechanic has looked and says when. Jobs before that day move, jobs after it stay. */
export async function setReadyOn(user: CurrentUser, id: number, readyOn: string) {
  if (readyOn <= today())
    throw invalid({ readyOn: 'Choose tomorrow or later. If it works now, press Repaired' });
  const result = await db.transaction().execute(async (tx) => {
    const { machine_id } = await openBreakdown(tx, id);
    await tx.updateTable('breakdowns').set({ ready_on: readyOn }).where('id', '=', id).execute();
    return closeTime(tx, user, { kind: 'REPAIR', machineId: machine_id, readyOn });
  });
  await sendWaitingMessages();
  return result;
}

/** Back at work. The parts that were fitted leave the store and count in this machine's cost. */
export const repaired = (user: CurrentUser, id: number, input: z.output<typeof repairInput>) =>
  db.transaction().execute(async (tx) => {
    const { machine_id } = await openBreakdown(tx, id);
    await tx
      .updateTable('breakdowns')
      .set({ fixed_at: now(), fixed_by: user.id, repair_shop_paise: paise(input.shopRupees) })
      .where('id', '=', id)
      .execute();
    await takeParts(tx, user, input.parts, { breakdown_id: id });
    await cut(tx, 'REPAIR', now(), { machine: machine_id });
    await logActivity(tx, user.id, 'Repaired machine', 'machine', machine_id);
  });

export const serviced = (
  user: CurrentUser,
  machineId: number,
  input: z.output<typeof serviceInput>,
) =>
  db.transaction().execute(async (tx) => {
    const machine = await tx
      .selectFrom('machines as m')
      .select(['m.id', 'm.service_every_hours'])
      .select(
        sql<number | null>`(SELECT max(coalesce(j.meter_end, j.meter_start)) FROM calendar_blocks c
          JOIN jobs j ON j.id = c.job_id WHERE c.machine_id = m.id)`.as('meter'),
      )
      .where('m.id', '=', machineId)
      .forUpdate()
      .executeTakeFirst();
    if (!machine?.service_every_hours) throw notFound('engine');
    if (input.meterReading < (machine.meter ?? 0))
      throw invalid({
        meterReading: `The last reading was ${machine.meter}. It cannot go down`,
      });
    const record = await tx
      .insertInto('service_records')
      .values({
        machine_id: machineId,
        meter_reading: input.meterReading,
        labour_paise: paise(input.labourRupees),
        note: input.note,
        done_by: user.id,
        done_at: now(),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await takeParts(tx, user, input.parts, { service_record_id: record.id });
    await logActivity(tx, user.id, 'Serviced machine', 'machine', machineId);
  });

/** A used part costs what was last paid for one. */
async function takeParts(
  tx: Db,
  user: CurrentUser,
  used: { partId: number; quantity: number }[],
  work: { service_record_id: number } | { breakdown_id: number },
) {
  for (const { partId, quantity } of used) {
    const part = await tx
      .selectFrom('spare_parts')
      .select('price_paise')
      .where('id', '=', partId)
      .executeTakeFirst();
    if (!part) throw notFound('part');
    await tx
      .insertInto('stock_moves')
      .values({
        part_id: partId,
        reason: 'USED',
        quantity: -quantity,
        price_paise: part.price_paise,
        moved_by: user.id,
        ...work,
      })
      .execute();
  }
}

/** The store. What is left is always bought minus used, never a number someone typed. */
export async function partsView() {
  const parts = await db
    .selectFrom('spare_parts as p')
    .select(['p.id', 'p.name', 'p.min_stock', 'p.price_paise'])
    .select((eb) => eb.ref('p.machine_type').$castTo<MachineType>().as('machine_type'))
    .select(
      sql<number>`(SELECT coalesce(sum(s.quantity), 0) FROM stock_moves s
        WHERE s.part_id = p.id)::int`.as('stock'),
    )
    .orderBy('p.name')
    .execute();
  return parts.map((part) => ({ ...part, toBuy: Math.max(0, part.min_stock - part.stock) }));
}

export const addPart = (user: CurrentUser, input: z.output<typeof partInput>) =>
  db.transaction().execute(async (tx) => {
    const part = await tx
      .insertInto('spare_parts')
      .values({
        name: input.name,
        machine_type: input.machineType,
        min_stock: input.minStock,
        price_paise: paise(input.rupees),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await logActivity(tx, user.id, 'Added part', 'part', part.id, input.name);
    return part;
  });

export const partBought = (user: CurrentUser, id: number, input: z.output<typeof boughtInput>) =>
  db.transaction().execute(async (tx) => {
    const price_paise = paise(input.rupees);
    const part = await tx
      .updateTable('spare_parts')
      .set({ price_paise })
      .where('id', '=', id)
      .returning('id')
      .executeTakeFirst();
    if (!part) throw notFound('part');
    await tx
      .insertInto('stock_moves')
      .values({
        part_id: id,
        reason: 'BOUGHT',
        quantity: input.quantity,
        price_paise,
        moved_by: user.id,
      })
      .execute();
  });

/** The owner adds machines. The number is given by the app, so two never get the same one. */
export const addMachine = (owner: CurrentUser, input: z.output<typeof newMachineInput>) =>
  db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const prefix = PREFIX[input.type];
    const { last } = await tx
      .selectFrom('machines')
      .select(sql<number>`coalesce(max(split_part(code, '-', 2)::int), 0)`.as('last'))
      .where('type', '=', input.type)
      .executeTakeFirstOrThrow();
    const machine = await tx
      .insertInto('machines')
      .values({
        ...input,
        code: `${prefix}-${last + 1}`,
        service_every_hours: DRIVEN.includes(input.type) ? SERVICE_EVERY_HOURS : null,
      })
      .returning(['id', 'code'])
      .executeTakeFirstOrThrow();
    await logActivity(tx, owner.id, 'Added machine', 'machine', machine.id, machine.code);
    return machine;
  });

export const renameMachine = (
  owner: CurrentUser,
  id: number,
  { name }: z.output<typeof changeMachineInput>,
) =>
  db.transaction().execute(async (tx) => {
    const machine = await tx
      .updateTable('machines')
      .set({ name })
      .where('id', '=', id)
      .returning('id')
      .executeTakeFirst();
    if (!machine) throw notFound('machine');
    await logActivity(tx, owner.id, 'Renamed machine', 'machine', id, name);
  });

/** A removed machine gets no new jobs. It stays saved, because past jobs and bills name it. */
export const setMachineActive = (owner: CurrentUser, id: number, active: boolean) =>
  db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const machine = await tx
      .selectFrom('machines')
      .select('code')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!machine) throw notFound('machine');
    if (!active) {
      const { jobs, last } = await tx
        .selectFrom('calendar_blocks as c')
        .innerJoin('jobs as j', 'j.id', 'c.job_id')
        .select((eb) => [eb.fn.countAll<number>().as('jobs'), eb.fn.max('c.starts_at').as('last')])
        .where('c.machine_id', '=', id)
        .where('j.status', 'in', ['PLANNED', 'STARTED'])
        .executeTakeFirstOrThrow();
      if (jobs)
        throw new AppError(
          409,
          `${machine.code} still has ${count(jobs, 'job')}, up to ${day(last)}. Wait until they are done, or report it broken so they move to another machine.`,
          { code: 'JOBS_LEFT' },
        );
    }
    await tx.updateTable('machines').set({ active }).where('id', '=', id).execute();
    await logActivity(
      tx,
      owner.id,
      active ? 'Brought back machine' : 'Removed machine',
      'machine',
      id,
      machine.code,
    );
  });
