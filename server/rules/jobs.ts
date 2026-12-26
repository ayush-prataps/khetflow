import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import type { z } from 'zod';
import { day, hours } from '@shared/format.ts';
import { chargeFor, meterProblem } from '@shared/job.ts';
import { DRIVEN, type Answer, type JobStatus, type RentalUnit } from '@shared/labels.ts';
import { atHour, dayOf } from '@shared/days.ts';
import type {
  dieselInput,
  finishInput,
  paymentInput,
  settleInput,
  startInput,
} from '@shared/schemas.ts';
import { now, today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import { addToBill } from './bills.ts';
import type { CurrentUser } from './login.ts';
import { bookWhatFollows } from './bookings.ts';
import { lockCalendar } from './calendar.ts';
import { sendWaitingMessages } from './messages.ts';
import { takePayment } from './payments.ts';

/** The tractor or harvester of a job. It has the engine, so it has the hour meter and the tank. */
const engineOf = (tx: Db, jobId: number) =>
  tx
    .selectFrom('calendar_blocks as c')
    .innerJoin('machines as m', 'm.id', 'c.machine_id')
    .select(['m.id', 'm.code'])
    .where('c.job_id', '=', jobId)
    .where('m.type', 'in', DRIVEN)
    .executeTakeFirstOrThrow();

const lastReading = sql<number | null>`(
  SELECT max(coalesce(before.meter_end, before.meter_start)) FROM jobs before
  JOIN calendar_blocks theirs ON theirs.job_id = before.id
  JOIN calendar_blocks mine ON mine.machine_id = theirs.machine_id
  JOIN machines m ON m.id = mine.machine_id AND m.type IN ('TRACTOR', 'HARVESTER')
  WHERE mine.job_id = j.id AND before.id <> j.id)`;

const jobs = (tx: Db) =>
  tx
    .selectFrom('jobs as j')
    .innerJoin('bookings as b', 'b.id', 'j.booking_id')
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
    .innerJoin('fields as x', 'x.id', 'b.field_id')
    .innerJoin('villages as v', 'v.id', 'x.village_id')
    .innerJoin('calendar_blocks as c', (join) =>
      join.onRef('c.job_id', '=', 'j.id').on('c.operator_id', 'is not', null),
    )
    .innerJoin('users as u', 'u.id', 'c.operator_id')
    .where('j.status', '<>', 'CALLED_OFF')
    .select([
      'j.id',
      'j.booking_id',
      'j.planned_start',
      'j.planned_end',
      'j.started_at',
      'j.finished_at',
    ])
    .select(['j.meter_start', 'j.meter_end', 'j.area_acres', 'j.stuck_hours'])
    .select(['b.token_no', 'b.acres as booked_acres', 'b.crop', 'b.rate_paise', 'b.farmer_id'])
    .select(['r.name as rental', 'f.name as farmer', 'f.phone', 'x.name as field'])
    .select(['v.name as village', 'u.name as operator'])
    .select((eb) => [
      eb.ref('j.status').$castTo<JobStatus>().as('status'),
      eb.ref('b.unit').$castTo<RentalUnit>().as('unit'),
      // The size as the farmer said it, unless the saved field was corrected after booking.
      sql<string | null>`CASE WHEN x.area_acres = b.acres AND x.said_unit = 'BIGHA'
        THEN trim_scale(x.said_value) || ' bigha' END`.as('said'),
      lastReading.as('last_reading'),
      // Over all their bills, so the operator can take the money that is really owed.
      sql<number>`(SELECT coalesce(sum(o.owed_paise), 0) FROM bill_dues o
        WHERE o.farmer_id = b.farmer_id)`.as('owed_paise'),
      // Set while one of its machines waits for the mechanic.
      sql<string | null>`(SELECT m.code || ': ' || d.problem FROM breakdowns d
        JOIN machines m ON m.id = d.machine_id JOIN calendar_blocks k ON k.machine_id = m.id
        WHERE k.job_id = j.id AND d.fixed_at IS NULL LIMIT 1)`.as('broken'),
      jsonArrayFrom(
        eb
          .selectFrom('calendar_blocks as k')
          .innerJoin('machines as m', 'm.id', 'k.machine_id')
          .select(['m.id', 'm.code', 'm.name'])
          .whereRef('k.job_id', '=', 'j.id')
          .orderBy(sql`m.type IN ('TRACTOR', 'HARVESTER')`, 'desc'),
      ).as('machines'),
      jsonArrayFrom(
        eb
          .selectFrom('diesel_fills as d')
          .innerJoin('machines as m', 'm.id', 'd.machine_id')
          .select(['d.id', 'd.entry_id', 'd.litres', 'd.filled_at', 'm.code'])
          .whereRef('d.job_id', '=', 'j.id')
          .orderBy('d.id'),
      ).as('diesel'),
    ]);

/** What an operator has to do, and what they finished today. */
export const myJobs = (user: CurrentUser) =>
  jobs(db)
    .where('c.operator_id', '=', user.id)
    .where((eb) =>
      eb.or([
        eb('j.status', 'in', ['PLANNED', 'STARTED']),
        eb('j.finished_at', '>=', atHour(today(), 0)),
      ]),
    )
    .orderBy('j.planned_start')
    .execute();

/** Holds the calendar still, so rain cannot move a job in the moment it is started. */
export async function takeMyJob(tx: Db, user: CurrentUser, id: number) {
  await lockCalendar(tx);
  const job = await jobs(tx)
    .where('j.id', '=', id)
    .where('c.operator_id', '=', user.id)
    .executeTakeFirst();
  if (!job) throw new AppError(409, 'This job is no longer yours. The office may have moved it.');
  return job;
}

const happenedAt = (secondsAgo: number) => new Date(now().getTime() - secondsAgo * 1000);

/** The phone sends a step again when it got no answer, so the same step twice is not an error. */
export const startJob = (user: CurrentUser, id: number, input: z.output<typeof startInput>) =>
  db.transaction().execute(async (tx) => {
    const job = await takeMyJob(tx, user, id);
    if (job.status !== 'PLANNED') {
      if (job.meter_start === input.meterStart) return;
      throw new AppError(409, 'This job was already started.');
    }
    if (dayOf(job.planned_start) > today())
      throw new AppError(409, `This job is on ${day(job.planned_start)}. It cannot start before.`);
    const other = await jobs(tx)
      .where('j.status', '=', 'STARTED')
      .where(
        sql<boolean>`EXISTS (SELECT 1 FROM calendar_blocks theirs JOIN calendar_blocks mine
          ON mine.machine_id = theirs.machine_id OR mine.operator_id = theirs.operator_id
          WHERE theirs.job_id = j.id AND mine.job_id = ${id})`,
      )
      .executeTakeFirst();
    if (other)
      throw new AppError(
        409,
        `The job for ${other.farmer} in ${other.village} is not finished yet. ${other.operator} has to finish it first.`,
      );
    const problem = meterProblem(input.meterStart, job.last_reading);
    if (problem) throw invalid({ meterStart: problem });
    await tx
      .updateTable('jobs')
      .set({
        status: 'STARTED',
        started_at: happenedAt(input.secondsAgo),
        meter_start: input.meterStart,
      })
      .where('id', '=', id)
      .execute();
  });

/** Operators sometimes fill the tank before starting or after finishing, so any of their jobs will do. */
export const addDiesel = (user: CurrentUser, id: number, input: z.output<typeof dieselInput>) =>
  db.transaction().execute(async (tx) => {
    await takeMyJob(tx, user, id);
    const engine = await engineOf(tx, id);
    await tx
      .insertInto('diesel_fills')
      .values({
        job_id: id,
        machine_id: engine.id,
        litres: input.litres,
        paise_per_litre: sql<number>`(SELECT paise_per_litre FROM diesel_price)`,
        filled_at: happenedAt(input.secondsAgo),
        filled_by: user.id,
        entry_id: input.entryId,
      })
      .onConflict((conflict) => conflict.column('entry_id').doNothing())
      .execute();
  });

/** Money handed over in the field, for a job this operator has finished. */
export async function payOnJob(
  user: CurrentUser,
  id: number,
  input: z.output<typeof paymentInput>,
) {
  const job = await jobs(db)
    .where('j.id', '=', id)
    .where('c.operator_id', '=', user.id)
    .executeTakeFirst();
  if (!job) throw notFound('job');
  if (job.status !== 'DONE')
    throw new AppError(409, 'This job is not on the bill yet. Take the money after that.');
  return takePayment(user, job.farmer_id, input);
}

/** Saves what was recorded and what the farmer answered. Only a signed job goes on the bill. */
export async function finishJob(
  user: CurrentUser,
  id: number,
  input: z.output<typeof finishInput>,
) {
  await db.transaction().execute((tx) => saveFinish(tx, user, id, input));
  await sendWaitingMessages();
}

async function saveFinish(
  tx: Db,
  user: CurrentUser,
  id: number,
  input: z.output<typeof finishInput>,
) {
  const job = await takeMyJob(tx, user, id);
  if (job.status !== 'STARTED') {
    if (job.meter_end === input.meterEnd) return;
    throw new AppError(
      409,
      job.status === 'PLANNED' ? 'Start this job first.' : 'This job was already finished.',
    );
  }
  const problem = meterProblem(input.meterStart, job.last_reading);
  if (problem) throw invalid({ meterStart: problem });
  const { workedHours, amountPaise } = chargeFor({
    ...input,
    unit: job.unit,
    ratePaise: job.rate_paise,
  });
  if (amountPaise !== input.shownAmountPaise)
    throw new AppError(409, 'The amount is different now. Please show it to the farmer again.');
  await checkFile(tx, user, input.photoFileId, 'FIELD_PHOTO');
  const agreed = input.answer === 'AGREED';
  if (agreed) await checkFile(tx, user, input.signatureFileId!, 'SIGNATURE');

  const finishedAt = new Date(Math.max(+happenedAt(input.secondsAgo), +job.started_at!));
  await tx
    .updateTable('jobs')
    .set({
      status: agreed ? 'DONE' : 'HELD',
      finished_at: finishedAt,
      meter_start: input.meterStart,
      meter_end: input.meterEnd,
      area_acres: input.acres,
      stuck_hours: input.stuckHours,
      photo_file_id: input.photoFileId,
      // What an hour pays today. A new pay later does not touch this job.
      pay_per_hour_paise: sql<number>`(SELECT pay_per_hour_paise FROM users WHERE id = ${user.id})`,
    })
    .where('id', '=', id)
    .execute();
  if (input.meterStart !== job.meter_start)
    await logActivity(
      tx,
      user.id,
      'Corrected start reading',
      'job',
      id,
      `${job.meter_start} to ${input.meterStart}`,
    );
  await tx
    .insertInto('job_confirmations')
    .values({
      job_id: id,
      answer: input.answer,
      signer_name: agreed ? input.signerName : null,
      signature_file_id: agreed ? input.signatureFileId : null,
      note: input.note,
      shown_hours: workedHours,
      shown_stuck_hours: input.stuckHours,
      shown_acres: input.acres,
      shown_amount_paise: amountPaise,
      answered_at: finishedAt,
    })
    .execute();
  await tx
    .updateTable('bookings')
    .set({ status: 'DONE' })
    .where('id', '=', job.booking_id)
    .execute();
  if (agreed) await addToBill(tx, id);
  // The rest of the field, or the straw reaper after a harvest, gets its own time at once.
  await bookWhatFollows(tx, user, job.booking_id, input.leftAcres);
}

async function checkFile(tx: Db, user: CurrentUser, id: number, kind: string) {
  const file = await tx
    .selectFrom('files')
    .select('id')
    .where('id', '=', id)
    .where('kind', '=', kind)
    .where('uploaded_by', '=', user.id)
    .executeTakeFirst();
  if (!file) throw notFound(kind === 'SIGNATURE' ? 'signature' : 'photo');
}

/** Everything about one job, for the office. */
export async function jobRecord(id: number) {
  const job = await jobs(db).select('j.photo_file_id').where('j.id', '=', id).executeTakeFirst();
  if (!job) throw notFound('job');
  const [confirmation, charge, settled] = await Promise.all([
    db
      .selectFrom('job_confirmations')
      .selectAll()
      .select((eb) => eb.ref('answer').$castTo<Answer>().as('answer'))
      .where('job_id', '=', id)
      .executeTakeFirst(),
    db.selectFrom('khata_entries').selectAll().where('job_id', '=', id).executeTakeFirst(),
    db
      .selectFrom('activity_log as a')
      .innerJoin('users as u', 'u.id', 'a.user_id')
      .select(['u.name as by', 'a.note', 'a.at'])
      .where('a.entity', '=', 'job')
      .where('a.action', '=', 'Settled job')
      .where('a.entity_id', '=', id)
      .executeTakeFirst(),
  ]);
  return {
    ...job,
    confirmation: confirmation ?? null,
    charge: charge ?? null,
    settled: settled ?? null,
  };
}

/** Finished work the farmer has not agreed to, oldest first. */
export const heldJobs = () =>
  jobs(db)
    .innerJoin('job_confirmations as a', 'a.job_id', 'j.id')
    .select(['a.note', 'a.shown_amount_paise'])
    .select((eb) => eb.ref('a.answer').$castTo<Answer>().as('answer'))
    .where('j.status', '=', 'HELD')
    .orderBy('j.finished_at')
    .execute();

/** The office agrees the figures with the farmer. The amount follows from them, as always. */
export const settleJob = (user: CurrentUser, id: number, input: z.output<typeof settleInput>) =>
  db.transaction().execute(async (tx) => {
    await lockCalendar(tx);
    const job = await jobs(tx).where('j.id', '=', id).executeTakeFirst();
    if (!job) throw notFound('job');
    if (job.status !== 'HELD') throw new AppError(409, 'This job is not waiting for a decision.');
    const { workedHours, engineHours } = chargeFor({
      unit: job.unit,
      ratePaise: job.rate_paise,
      meterStart: job.meter_start!,
      meterEnd: job.meter_end!,
      ...input,
    });
    if (workedHours <= 0)
      throw invalid({ stuckHours: `The engine ran only ${hours(engineHours)} in all` });
    await tx
      .updateTable('jobs')
      .set({ status: 'DONE', area_acres: input.acres, stuck_hours: input.stuckHours })
      .where('id', '=', id)
      .execute();
    await logActivity(tx, user.id, 'Settled job', 'job', id, input.note);
    await addToBill(tx, id);
  });
