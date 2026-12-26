import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { beforeEach, describe, expect, test } from 'vitest';
import { today } from '../server/clock.ts';
import { db } from '../server/db.ts';
import { planAsOf } from '../server/rules/plan.ts';
import { chargeFor, seasonOf } from '../shared/job.ts';
import { addDays, atHour, dayOf } from '../shared/plan.ts';
import { addFarmer, inDays, logInAs, RENTAL, seedDrill, useApp, type Person } from './helpers.ts';

useApp();
const ME = 3;
const TRACTOR = 1;
const DRILL = 9;
const MANAGER = { id: 2, name: 'Test MANAGER', role: 'MANAGER' as const };
const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(60)]);
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(60)]);

let manager: Person;
let operator: Person;
let photoFileId: number;
let signatureFileId: number;
let phones = 0;
beforeEach(async () => {
  [manager, operator] = await Promise.all([logInAs('MANAGER'), logInAs('OPERATOR')]);
  photoFileId = (await operator('POST', '/my/photos', JPEG)).body.id;
  signatureFileId = (await operator('POST', '/my/signatures', PNG)).body.id;
});

/** A booked job with a time, held by a tractor, a drill when needed, and the operator. */
async function newJob({
  rental = RENTAL.ROTAVATOR,
  day = today(),
  from = 6,
  to = 8,
  operatorId = ME,
  tractor = TRACTOR,
  farmer = undefined as { farmerId: number; fieldId: number } | undefined,
} = {}) {
  const family =
    farmer ?? (await addFarmer(manager, 'Ramesh Patidar', `70002${10_000 + ++phones}`));
  const booked = await manager('POST', '/bookings', seedDrill(family, { rentalTypeId: rental }));
  const time = { from: atHour(day, from), to: atHour(day, to) };
  const { id } = await db
    .insertInto('jobs')
    .values({ booking_id: booked.body.id, planned_start: time.from, planned_end: time.to })
    .returning('id')
    .executeTakeFirstOrThrow();
  const held = { reason: 'JOB', job_id: id, starts_at: time.from, ends_at: time.to };
  await db
    .insertInto('calendar_blocks')
    .values([
      { ...held, machine_id: tractor },
      ...(rental === RENTAL.SEED_DRILL ? [{ ...held, machine_id: DRILL }] : []),
      { ...held, operator_id: operatorId },
    ])
    .execute();
  await db
    .updateTable('bookings')
    .set({ status: 'SCHEDULED' })
    .where('id', '=', booked.body.id)
    .execute();
  return { ...family, id, bookingId: booked.body.id as number };
}
const start = (job: { id: number }, meterStart: unknown = 1200) =>
  operator('POST', `/my/jobs/${job.id}/start`, { meterStart });
/** 3.5 engine hours with 1 stuck, at ₹1,000 an hour. */
const signed = (extra: object = {}) => ({
  meterStart: 1200,
  meterEnd: 1203.5,
  acres: 3,
  stuckHours: 1,
  photoFileId,
  answer: 'AGREED',
  signerName: 'Ramesh Patidar',
  signatureFileId,
  shownAmountPaise: 250_000,
  ...extra,
});
const finish = (job: { id: number }, extra?: object) =>
  operator('POST', `/my/jobs/${job.id}/finish`, signed(extra));
const billLines = () => db.selectFrom('khata_entries').selectAll().orderBy('id').execute();
const statusOf = async (job: { id: number }) =>
  (await db.selectFrom('jobs').select('status').where('id', '=', job.id).executeTakeFirstOrThrow())
    .status;

describe('what a job costs', () => {
  const job = { ratePaise: 100_000, meterStart: 1200, meterEnd: 1203.5, acres: 3, stuckHours: 1 };
  test('by the hour, stuck time is left out. By the acre, the measured acres count', () => {
    expect(chargeFor({ ...job, unit: 'HOUR' })).toEqual({
      engineHours: 3.5,
      workedHours: 2.5,
      quantity: 2.5,
      amountPaise: 250_000,
    });
    expect(chargeFor({ ...job, unit: 'ACRE', ratePaise: 90_000 }).amountPaise).toBe(270_000);
  });
  test('is exact to the paisa for every size and reading', () => {
    for (let hundredths = 1; hundredths <= 5_000; hundredths++) {
      const exact = (BigInt(hundredths) * 85_055n * 2n + 100n) / 200n;
      const acres = hundredths / 100;
      expect(chargeFor({ ...job, unit: 'ACRE', acres, ratePaise: 85_055 }).amountPaise).toBe(
        Number(exact),
      );
      const meterEnd = Number((1200.7 + hundredths / 10).toFixed(1));
      const { engineHours } = chargeFor({ ...job, unit: 'HOUR', meterStart: 1200.7, meterEnd });
      expect(engineHours).toBe(hundredths / 10);
    }
  });
  test('falls in the season of the day it was finished', () => {
    expect(
      ['2026-05-31', '2026-06-01', '2026-10-31', '2026-11-01', '2027-01-15'].map(seasonOf),
    ).toEqual(['Rabi 2025-26', 'Kharif 2026', 'Kharif 2026', 'Rabi 2026-27', 'Rabi 2026-27']);
  });
});

describe('the job sheet', () => {
  test('goes from start to a signed bill, and nobody types an amount', async () => {
    const job = await newJob();
    expect((await operator('GET', '/my/jobs')).body).toMatchObject([
      { id: job.id, status: 'PLANNED', booked_acres: 3.31, said: '12 bigha', last_reading: null },
    ]);
    expect((await start(job)).status).toBe(200);
    const fill = { entryId: randomUUID(), litres: 25.5 };
    expect((await operator('POST', `/my/jobs/${job.id}/diesel`, fill)).status).toBe(200);
    expect((await finish(job)).status).toBe(200);

    const record = (await manager('GET', `/jobs/${job.id}`)).body;
    expect(record).toMatchObject({
      status: 'DONE',
      booked_acres: 3.31,
      area_acres: 3,
      stuck_hours: 1,
      diesel: [{ litres: 25.5, code: 'TR-1' }],
      confirmation: {
        answer: 'AGREED',
        signer_name: 'Ramesh Patidar',
        shown_amount_paise: 250_000,
      },
      charge: { quantity: 2.5, rate_paise: 100_000, amount_paise: 250_000 },
    });
    expect((await manager('GET', `/files/${record.photo_file_id}`)).status).toBe(200);
    expect((await manager('GET', '/bookings?list=DONE')).body.totals.DONE).toBe(1);
  });

  test('two jobs of one farmer in a season make one bill', async () => {
    const first = await newJob();
    await start(first);
    await finish(first);
    const second = await newJob({ rental: RENTAL.SEED_DRILL, from: 9, to: 11, farmer: first });
    expect((await start(second, 1204)).body).toEqual({ ok: true });
    const done = await finish(second, {
      meterStart: 1204,
      meterEnd: 1206,
      stuckHours: 0,
      shownAmountPaise: 270_000,
    });
    expect(done.body).toEqual({ ok: true });
    const { rows } = (await manager('GET', '/bills')).body;
    expect(rows).toMatchObject([{ id: 2001, jobs: 2, total_paise: 520_000 }]);
    const bill = (await manager('GET', '/bills/2001')).body;
    expect(bill.lines).toMatchObject([
      { rental: 'Tractor + Rotavator', engine_hours: 3.5, stuck_hours: 1, amount_paise: 250_000 },
      { rental: 'Seed Drill', quantity: 3, unit: 'ACRE', amount_paise: 270_000 },
    ]);
  });

  test('a step sent twice, even at the same moment, is saved once', async () => {
    const job = await newJob();
    const fill = { entryId: randomUUID(), litres: 20 };
    const twice = async (send: () => Promise<{ status: number }>) =>
      (await Promise.all([send(), send(), send()])).map((answer) => answer.status);
    expect(await twice(() => start(job))).toEqual([200, 200, 200]);
    expect(await twice(() => operator('POST', `/my/jobs/${job.id}/diesel`, fill))).toEqual([
      200, 200, 200,
    ]);
    expect(await twice(() => finish(job))).toEqual([200, 200, 200]);
    expect(await billLines()).toHaveLength(1);
    expect(await db.selectFrom('diesel_fills').selectAll().execute()).toHaveLength(1);
  });

  test('keeps the time it happened, and a late finish is accepted with the next job due', async () => {
    const job = await newJob();
    await newJob({ from: 9, to: 11 });
    await operator('POST', `/my/jobs/${job.id}/start`, { meterStart: 1200, secondsAgo: 7200 });
    expect((await finish(job, { secondsAgo: 600 })).status).toBe(200);
    const { started_at, finished_at } = await db
      .selectFrom('jobs')
      .select(['started_at', 'finished_at'])
      .where('id', '=', job.id)
      .executeTakeFirstOrThrow();
    const minutesAgo = (at: Date | null) => Math.round((Date.now() - +at!) / 60_000);
    expect([minutesAgo(started_at), minutesAgo(finished_at)]).toEqual([120, 10]);
  });

  test('refuses readings and figures that cannot be right, and names the box', async () => {
    const job = await newJob();
    for (const wrong of ['', null, -1, 'abc', 12.34])
      expect([wrong, (await start(job, wrong)).status]).toEqual([wrong, 400]);
    await start(job);
    const wrong: [string, object][] = [
      ['meterEnd', { meterEnd: 1200 }],
      ['meterEnd', { meterEnd: 1190 }],
      ['meterEnd', { meterEnd: 1230 }],
      ['stuckHours', { stuckHours: 3.5 }],
      ['stuckHours', { stuckHours: 0.1 }],
      ['acres', { acres: '' }],
      ['acres', { acres: 0 }],
      ['photoFileId', { photoFileId: null }],
      ['signerName', { signerName: ' ' }],
      ['signatureFileId', { signatureFileId: null }],
      ['note', { answer: 'NOT_RIGHT' }],
    ];
    for (const [box, extra] of wrong) {
      const { status, body } = await finish(job, extra);
      expect([box, status, Object.keys(body.fields)]).toEqual([box, 400, [box]]);
    }
    expect((await finish(job, { shownAmountPaise: 1 })).status).toBe(409);
    // A signature is not a photo, and only real pictures are kept.
    expect((await finish(job, { photoFileId: signatureFileId })).status).toBe(404);
    expect(
      (await operator('POST', '/my/photos', Buffer.from('<script>alert(1)</script>'))).status,
    ).toBe(400);
    expect(await statusOf(job)).toBe('STARTED');
  });

  test('a meter never goes back between jobs, and a mistyped start can be corrected', async () => {
    const first = await newJob();
    await start(first);
    await finish(first);
    const second = await newJob({ from: 9, to: 11 });
    expect((await start(second, 1203)).body.fields.meterStart).toContain('1203.5');
    expect((await start(second, 12_035)).status).toBe(400);
    await start(second, 1240);
    const right = { meterStart: 1204, meterEnd: 1207.5 };
    expect((await finish(second, right)).status).toBe(200);
    const log = await db
      .selectFrom('activity_log')
      .select('note')
      .where('entity', '=', 'job')
      .execute();
    expect(log).toEqual([{ note: '1240 to 1204' }]);
  });

  test('only my own job, on its own day, one at a time', async () => {
    const { id: other } = await db
      .insertInto('users')
      .values({ name: 'Other', phone: '9000000009', role: 'OPERATOR', password_hash: 'x' })
      .returning('id')
      .executeTakeFirstOrThrow();
    expect((await start(await newJob({ operatorId: other, from: 15, to: 16 }))).status).toBe(409);
    expect((await start(await newJob({ day: inDays(1) }))).body.message).toContain('cannot start');
    await start(await newJob());
    expect((await start(await newJob({ from: 9, to: 11 }))).body.message).toContain('not finished');
  });
});

describe('when the farmer does not agree', () => {
  const dispute = {
    answer: 'NOT_RIGHT',
    note: 'Says it was 2 hours',
    signerName: null,
    signatureFileId: null,
  };

  test('nothing is charged until the office settles it, and the first figures are kept', async () => {
    const job = await newJob();
    await start(job);
    expect((await finish(job, dispute)).status).toBe(200);
    expect(await billLines()).toHaveLength(0);
    expect((await manager('GET', '/today')).body.held).toBe(1);
    expect((await manager('GET', '/jobs/held')).body).toMatchObject([
      { id: job.id, note: 'Says it was 2 hours', shown_amount_paise: 250_000 },
    ]);

    const settle = (input: object) => manager('POST', `/jobs/${job.id}/settle`, input);
    expect((await settle({ acres: 3, stuckHours: 1.5, note: '' })).status).toBe(400);
    expect((await settle({ acres: 3, stuckHours: 3.5, note: 'Agreed' })).status).toBe(400);
    expect((await settle({ acres: 3, stuckHours: 1.5, note: 'Agreed on phone' })).status).toBe(200);
    expect((await settle({ acres: 3, stuckHours: 0, note: 'Again' })).status).toBe(409);
    expect(await billLines()).toMatchObject([{ quantity: 2, amount_paise: 200_000 }]);
    expect((await manager('GET', `/jobs/${job.id}`)).body).toMatchObject({
      stuck_hours: 1.5,
      confirmation: { answer: 'NOT_RIGHT', shown_stuck_hours: 1, shown_amount_paise: 250_000 },
      settled: { by: 'Test MANAGER', note: 'Agreed on phone' },
    });
  });
});

describe('the database keeps the record honest', () => {
  test('it refuses an amount that does not follow, and any change to history', async () => {
    const job = await newJob();
    await start(job);
    await finish(job);
    const line = { bill_id: 2001, quantity: 2, unit: 'HOUR', rate_paise: 100_000 };
    const next = await newJob({ from: 9, to: 11 });
    const add = (extra: object) =>
      db
        .insertInto('khata_entries')
        .values({ ...line, job_id: next.id, amount_paise: 200_000, ...extra })
        .execute();
    await expect(add({ amount_paise: 199_999 })).rejects.toThrow('amount_follows_record');
    await expect(add({ job_id: job.id })).rejects.toThrow('job_charged_once');
    for (const change of [
      sql`UPDATE khata_entries SET quantity = 1, amount_paise = 100000`,
      sql`DELETE FROM khata_entries`,
      sql`UPDATE job_confirmations SET shown_acres = 9`,
      sql`DELETE FROM job_confirmations`,
    ])
      await expect(change.execute(db)).rejects.toThrow('cannot be changed');
    await expect(
      sql`UPDATE jobs SET photo_file_id = NULL WHERE id = ${job.id}`.execute(db),
    ).rejects.toThrow('finished_job_is_recorded');
  });
});

describe('the plan and work under way', () => {
  test('rain leaves a started job alone, and it cannot be cancelled', async () => {
    const late = await newJob({ from: 17, to: 18 });
    await start(late);
    const change = { kind: 'RAIN' as const, from: today(), until: inDays(1) };
    await planAsOf(MANAGER, change, atHour(today(), 7));
    expect(await statusOf(late)).toBe('STARTED');
    expect(
      (await manager('POST', `/bookings/${late.bookingId}/cancel`, { reason: 'x' })).status,
    ).toBe(409);
    expect((await finish(late)).status).toBe(200);
  });

  test('an operator who goes home after a job keeps it, and the machine rests in the rain after it', async () => {
    const done = await newJob();
    await start(done);
    await finish(done);
    const working = await newJob({ from: 9, to: 11 });
    await start(working, 1204);
    const later = await newJob({ from: 15, to: 16 });
    const away = { kind: 'LEAVE' as const, operatorId: ME, from: today(), to: today() };
    await planAsOf(MANAGER, away, atHour(today(), 10));
    expect([await statusOf(done), await statusOf(working), await statusOf(later)]).toEqual([
      'DONE',
      'STARTED',
      'CALLED_OFF',
    ]);
    const wet = { kind: 'RAIN' as const, from: today(), until: inDays(1) };
    await planAsOf(MANAGER, wet, atHour(today(), 10));
    expect([await statusOf(done), await statusOf(working)]).toEqual(['DONE', 'STARTED']);
    expect((await finish(working, { meterStart: 1204, meterEnd: 1207.5 })).status).toBe(200);
  });

  test('a machine still at work past its time gets no new job that day', async () => {
    const running = await newJob();
    await start(running);
    const waiting = await addFarmer(manager, 'Suresh Patidar', '7000200099');
    await manager('POST', '/bookings', seedDrill(waiting, { wantedFrom: today() }));
    const { moves } = await planAsOf(MANAGER, { kind: 'QUEUE' }, atHour(today(), 9));
    expect(moves.map((move) => dayOf(move.after!.start))).toEqual([addDays(today(), 1)]);
  });

  /** A finished job of 3.5 engine hours on one tractor, with one fill. */
  async function filledJob(tractor: number, from: number, litres: number) {
    const job = await newJob({ tractor, from, to: from + 2 });
    await start(job);
    await operator('POST', `/my/jobs/${job.id}/diesel`, { entryId: randomUUID(), litres });
    await finish(job);
    return job;
  }

  test('every fill is shown with its machine, job and operator', async () => {
    const done = await filledJob(1, 6, 14);
    const going = await newJob({ from: 9, to: 11 });
    await operator('POST', `/my/jobs/${going.id}/diesel`, { entryId: randomUUID(), litres: 40 });
    const machines = (await manager('GET', '/diesel')).body;
    // The 40 litres are listed, but not compared: their job has no engine hours yet.
    expect(machines).toMatchObject([
      { code: 'TR-1', litres: 14, hours: 3.5, perHour: 4, normal: null, tooMuch: false },
    ]);
    expect(machines[0].work).toMatchObject([
      { id: going.id, hours: null, fills: [{ litres: 40 }] },
      { id: done.id, hours: 3.5, fills: [{ litres: 14, operator: 'Test OPERATOR' }] },
    ]);
  });

  test('a tractor that uses far more than the others is marked', async () => {
    await filledJob(1, 6, 14);
    await filledJob(2, 9, 35);
    await filledJob(3, 12, 14);
    const machines = (await manager('GET', '/diesel')).body;
    expect(machines).toMatchObject([
      {
        code: 'TR-2',
        perHour: 10,
        normal: 4,
        needed: 14,
        tooMuch: true,
        work: [{ tooMuch: true }],
      },
      { code: 'TR-1', perHour: 4, normal: 4, tooMuch: false },
      { code: 'TR-3', perHour: 4, normal: 4, tooMuch: false },
    ]);
  });
});
