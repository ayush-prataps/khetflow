import { sql } from 'kysely';
import { beforeEach, describe, expect, test } from 'vitest';
import { atHour } from '../shared/days.ts';
import { db } from '../server/db.ts';
import {
  addFarmer,
  BAROTHA,
  dropTime,
  inDays,
  logInAs,
  RENTAL,
  SANWER,
  seedDrill,
  send,
  useApp,
  type Person,
} from './helpers.ts';

useApp();
let manager: Person;
beforeEach(async () => {
  manager = await logInAs('MANAGER');
});

const TOMORROW = inDays(1);
const MINUTE = 60_000;
const operators = (names: string[]) =>
  db
    .insertInto('users')
    .values(
      names.map((name, i) => ({
        name,
        phone: `90000001${String(i).padStart(2, '0')}`,
        role: 'OPERATOR',
        password_hash: 'cannot log in',
      })),
    )
    .execute();

/** Books a seed drill for a new farmer. Earlier numbers asked earlier. */
async function book(number: number, extra: object = {}, villageId = SANWER) {
  const phone = `70002${String(number).padStart(5, '0')}`;
  const family = await addFarmer(manager, `Farmer ${number}`, phone, 12);
  if (villageId !== SANWER)
    await db
      .updateTable('fields')
      .set({ village_id: villageId })
      .where('id', '=', family.fieldId)
      .execute();
  const { status, body } = await manager('POST', '/bookings', seedDrill(family, extra));
  if (status !== 201) throw new Error(body.message);
  await db
    .updateTable('bookings')
    .set({ asked_at: new Date(Date.now() - (1000 - number) * MINUTE) })
    .where('id', '=', body.id)
    .execute();
  return body.id as number;
}
/** A booking whose time was taken out again, for writing to the calendar by hand. */
async function bookWithoutTime(number: number, extra: object = {}, villageId = SANWER) {
  // Each on a day of its own week, so many fit while there is only one operator.
  const day = inDays(10 + number);
  const id = await book(number, { day, ...extra }, villageId);
  await dropTime(id);
  return id;
}

const plannedJobs = () =>
  db
    .selectFrom('jobs')
    .select(['id', 'booking_id', 'planned_start', 'planned_end'])
    .where('status', '=', 'PLANNED')
    .orderBy('planned_start')
    .orderBy('booking_id')
    .execute();

/** Pairs of jobs that one machine or operator could not do both of. The answer must always be 0. */
async function brokenPromises() {
  const { rows } = await sql<{ total: number }>`
    SELECT count(*)::int AS total FROM calendar_blocks a JOIN calendar_blocks b
      ON a.id < b.id AND (a.machine_id = b.machine_id OR a.operator_id = b.operator_id)
    WHERE tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)
      OR a.reason = 'JOB' AND b.reason = 'JOB'
        AND greatest(a.starts_at, b.starts_at) - least(a.ends_at, b.ends_at)
          < make_interval(mins => drive_minutes(job_village(a.job_id), job_village(b.job_id)))
  `.execute(db);
  return rows[0]!.total;
}

describe('the database never allows a double promise', () => {
  /** Writes straight to the calendar, as a mistake in our own code might. */
  async function promise(bookingId: number, from: Date, minutes: number, machineId = 1) {
    const to = new Date(+from + minutes * MINUTE);
    return db.transaction().execute(async (tx) => {
      const job = await tx
        .insertInto('jobs')
        .values({ booking_id: bookingId, planned_start: from, planned_end: to })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx
        .insertInto('calendar_blocks')
        .values({
          machine_id: machineId,
          reason: 'JOB',
          job_id: job.id,
          starts_at: from,
          ends_at: to,
        })
        .execute();
    });
  }
  const worked = (results: PromiseSettledResult<void>[]) =>
    results.filter((result) => result.status === 'fulfilled').length;

  test('30 people promise one tractor at the same moment, and one succeeds', async () => {
    const ids: number[] = [];
    for (let i = 1; i <= 30; i++) ids.push(await bookWithoutTime(i));
    const results = await Promise.allSettled(
      ids.map((id, i) => promise(id, new Date(+atHour(TOMORROW, 8) + i * MINUTE), 120)),
    );
    expect(worked(results)).toBe(1);
    expect(await plannedJobs()).toHaveLength(1);
  });

  test('a job too close to drive to is refused, and one with enough time is accepted', async () => {
    const [here, far, farLater] = [
      await bookWithoutTime(1),
      await bookWithoutTime(2, {}, BAROTHA),
      await bookWithoutTime(3, {}, BAROTHA),
    ];
    const { rows } = await sql<{ minutes: number }>`
      SELECT drive_minutes(${SANWER}, ${BAROTHA}) AS minutes`.execute(db);
    const drive = rows[0]!.minutes;
    expect(drive).toBe(145);
    const ends = atHour(TOMORROW, 8);
    await promise(here, atHour(TOMORROW, 6), 120);
    await expect(promise(far, new Date(+ends + (drive - 1) * MINUTE), 60)).rejects.toMatchObject({
      constraint: 'enough_drive_time',
    });
    await promise(farLater, new Date(+ends + drive * MINUTE), 60);
    expect(await brokenPromises()).toBe(0);
  });

  test('two neighbouring jobs saved at the same moment cannot both slip past the drive time', async () => {
    const pairs: [number, number][] = [];
    for (let i = 0; i < 8; i++)
      pairs.push([await bookWithoutTime(i * 2 + 1), await bookWithoutTime(i * 2 + 2, {}, BAROTHA)]);
    for (const [i, [near, far]] of pairs.entries()) {
      const day = inDays(i + 1);
      const results = await Promise.allSettled([
        promise(near, atHour(day, 8), 60),
        promise(far, atHour(day, 9.5), 60),
      ]);
      expect(worked(results)).toBe(1);
    }
    expect(await brokenPromises()).toBe(0);
  });
});

describe('giving times', () => {
  test('each caller gets the first free time, and nobody already booked is moved', async () => {
    const ids = [await book(1), await book(2), await book(3)];
    const before = await plannedJobs();
    // One operator in this test, so the jobs follow each other.
    expect(before.map((job) => job.booking_id)).toEqual(ids);
    await book(4);
    expect((await plannedJobs()).slice(0, 3)).toEqual(before);
    expect(await brokenPromises()).toBe(0);
  });

  test('twenty families are booked in one action, without a single double promise', async () => {
    await operators(['Bhagwan', 'Chetan', 'Deepak', 'Firoz', 'Govind', 'Hemraj', 'Irfan']);
    const families = [];
    for (let i = 1; i <= 20; i++) {
      const family = await addFarmer(manager, `Farmer ${i}`, String(7000300000 + i), 12);
      if (i % 3 === 0)
        await db
          .updateTable('fields')
          .set({ village_id: BAROTHA })
          .where('id', '=', family.fieldId)
          .execute();
      families.push(family);
    }
    const order = { rentalTypeId: RENTAL.SEED_DRILL, crop: 'WHEAT', day: TOMORROW, families };
    const { status } = await manager('POST', '/bookings/group', {
      ...order,
      callerPhone: '7000300001',
    });
    expect(status).toBe(201);
    const jobs = await plannedJobs();
    expect(jobs).toHaveLength(20);
    for (const job of jobs) {
      const hour = (at: Date) => (at.getTime() / 3_600_000 + 5.5) % 24;
      expect(hour(job.planned_start)).toBeGreaterThanOrEqual(6);
      expect(hour(job.planned_end)).toBeLessThanOrEqual(19);
      expect(job.planned_start >= atHour(TOMORROW, 6)).toBe(true);
    }
    expect(await brokenPromises()).toBe(0);
  });

  test('an operator stays with the same tractor all day', async () => {
    await operators(['Bhagwan', 'Chetan', 'Deepak']);
    for (let i = 1; i <= 24; i++) await book(i, {}, i % 3 ? SANWER : BAROTHA);
    const { rows } = await sql<{ jobs: number; operators: number }>`
      SELECT count(*)::int AS jobs, count(DISTINCT o.operator_id)::int AS operators
      FROM calendar_blocks t
        JOIN machines m ON m.id = t.machine_id AND m.type = 'TRACTOR'
        JOIN calendar_blocks o ON o.job_id = t.job_id AND o.operator_id IS NOT NULL
      GROUP BY t.machine_id, (t.starts_at AT TIME ZONE 'Asia/Kolkata')::date`.execute(db);
    expect(rows.some((day) => day.jobs > 1)).toBe(true);
    expect(rows.every((day) => day.operators === 1)).toBe(true);
    expect(await brokenPromises()).toBe(0);
  });

  test('cancelling a booking gives the time back and keeps the reason', async () => {
    const id = await book(1);
    await manager('POST', `/bookings/${id}/cancel`, { reason: 'Not needed' });
    expect(await db.selectFrom('calendar_blocks').selectAll().execute()).toHaveLength(0);
    const job = await db.selectFrom('jobs').selectAll().executeTakeFirstOrThrow();
    expect(job).toMatchObject({
      status: 'CALLED_OFF',
      called_off_reason: 'Booking cancelled: Not needed',
    });
  });
});

test('the calendar shows seven days with their jobs and rain', async () => {
  await book(1, { day: inDays(1) });
  await manager('POST', '/calendar/rain', { from: TOMORROW, until: inDays(3) });
  const { days } = (await manager('GET', '/today')).body;
  expect(days.map((day: { jobs: number }) => day.jobs)).toEqual([0, 0, 0, 1, 0, 0, 0]);
  expect(days.map((day: { rain: boolean }) => day.rain)).toEqual([
    ...[false, true, true],
    ...[false, false, false, false],
  ]);
  // The chosen day comes first, and the work of three days is shown.
  await book(2, { day: inDays(4) });
  await book(3, { day: inDays(5) });
  const from = async (day: string) => (await manager('GET', `/calendar?day=${day}`)).body;
  const shown = await from(inDays(3));
  expect(shown.days[0].day).toBe(inDays(3));
  const jobs = shown.machines
    .filter((one: { type: string }) => one.type === 'TRACTOR')
    .flatMap((one: { blocks: { reason: string }[] }) => one.blocks);
  expect(jobs.filter((one: { reason: string }) => one.reason === 'JOB')).toHaveLength(3);
});

describe('rain', () => {
  const rain = { from: TOMORROW, until: inDays(2) };
  const wet = (days: object = rain) => manager('POST', '/calendar/rain', days);
  const kinds = async () =>
    (await db.selectFrom('messages').select('kind').orderBy('id').execute()).map((one) => one.kind);

  test('moves only the jobs of the wet day, and nobody else by a minute', async () => {
    const wetDay = [await book(1), await book(2)];
    const dryDay = [await book(3, { day: inDays(2) }), await book(4, { day: inDays(2) })];
    const before = await plannedJobs();
    const { status, body } = await wet();
    expect(status).toBe(200);
    expect(body).toMatchObject({ cancelled: [], sameTime: 0 });
    expect(body.moved.map((one: { bookingId: number }) => one.bookingId)).toEqual(wetDay);
    const after = await plannedJobs();
    const of = (jobs: typeof after, ids: number[]) =>
      jobs.filter((job) => ids.includes(job.booking_id));
    expect(of(after, dryDay)).toEqual(of(before, dryDay));
    expect(of(after, wetDay).every((job) => job.planned_start >= atHour(inDays(2), 6))).toBe(true);
    const calledOff = await db
      .selectFrom('jobs')
      .select('called_off_reason')
      .where('status', '=', 'CALLED_OFF')
      .execute();
    expect(calledOff).toEqual(Array(2).fill({ called_off_reason: 'Rain' }));
    expect(await kinds()).toEqual([...Array(4).fill('BOOKED'), 'MOVED', 'MOVED']);
    expect(await brokenPromises()).toBe(0);
  });

  test('whoever asked first gets the first free time after it', async () => {
    const later = await book(9);
    const first = await book(1);
    await wet();
    expect((await plannedJobs()).map((job) => job.booking_id)).toEqual([first, later]);
  });

  test('with seven full days ahead the booking is cancelled, and the farmer is told', async () => {
    const id = await book(1);
    const { body } = await wet({ from: TOMORROW, until: inDays(9) });
    expect(body.moved).toEqual([]);
    expect(body.cancelled).toMatchObject([{ bookingId: id, farmer: 'Farmer 1', after: null }]);
    const booking = await db
      .selectFrom('bookings')
      .select(['status', 'cancelled_reason'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(booking).toEqual({
      status: 'CANCELLED',
      cancelled_reason: 'Rain, no free time within 7 days',
    });
    expect(await kinds()).toEqual(['BOOKED', 'CALLED_OFF']);
    expect(
      await db.selectFrom('calendar_blocks').select('id').where('reason', '=', 'JOB').execute(),
    ).toEqual([]);
  });

  test('nothing is booked on a wet day, and a dry day opens again', async () => {
    await wet({ from: TOMORROW, until: inDays(3) });
    await book(1);
    expect((await plannedJobs())[0]!.planned_start).toEqual(atHour(inDays(3), 6));
    await manager('POST', '/calendar/rain-over', { day: inDays(2) });
    await book(2);
    expect((await plannedJobs())[0]!.planned_start).toEqual(atHour(inDays(2), 6));
  });

  test('longer rain replaces the first guess', async () => {
    await book(1);
    await wet();
    expect((await wet({ from: TOMORROW, until: inDays(5) })).status).toBe(200);
    const [job] = await plannedJobs();
    expect(job!.planned_start).toEqual(atHour(inDays(5), 6));
    expect(await brokenPromises()).toBe(0);
  });

  test('pressed twice at the same moment, every farmer still has one time', async () => {
    for (let i = 1; i <= 4; i++) await book(i);
    await Promise.all([wet(), wet()]);
    const jobs = await plannedJobs();
    expect(new Set(jobs.map((job) => job.booking_id)).size).toBe(4);
    expect(jobs).toHaveLength(4);
    expect((await kinds()).filter((kind) => kind === 'MOVED')).toHaveLength(4);
    expect(await brokenPromises()).toBe(0);
  });

  test('a day already gone is refused', async () => {
    expect((await wet({ from: inDays(-1), until: TOMORROW })).status).toBe(400);
  });
});

describe('an operator goes home', () => {
  const driverOf = async (bookingId: number) =>
    (
      await db
        .selectFrom('calendar_blocks as c')
        .innerJoin('jobs as j', 'j.id', 'c.job_id')
        .select('c.operator_id')
        .where('j.booking_id', '=', bookingId)
        .where('j.status', '=', 'PLANNED')
        .where('c.operator_id', 'is not', null)
        .executeTakeFirstOrThrow()
    ).operator_id!;
  const away = (operatorId: number) =>
    manager('POST', '/calendar/operator-away', { operatorId, from: TOMORROW, to: inDays(2) });

  test('another operator takes the job at the same time', async () => {
    await operators(['Second operator']);
    const booking = await book(1);
    const [before] = await plannedJobs();
    const driver = await driverOf(booking);
    const { body } = await away(driver);
    expect(body).toMatchObject({ moved: [], cancelled: [], sameTime: 1 });
    expect(await plannedJobs()).toEqual([before]);
    expect(await driverOf(booking)).not.toBe(driver);
  });

  test('with nobody to take over, the job moves until the operator is back', async () => {
    const booking = await book(1);
    const driver = await driverOf(booking);
    await away(driver);
    expect((await plannedJobs())[0]!.planned_start).toEqual(atHour(inDays(3), 6));
    expect((await away(driver)).status).toBe(400);
    await manager('POST', '/calendar/operator-back', { operatorId: driver, day: inDays(2) });
    const { body } = await manager('GET', `/calendar?day=${inDays(2)}`);
    // Only the moved job is left on the calendar, no time away.
    expect(body.operators[0].blocks).toMatchObject([{ reason: 'JOB' }]);
  });
});

describe('the agreed rate of a farmer group', () => {
  async function group(member: number) {
    const { id } = await db
      .insertInto('farmer_groups')
      .values({ name: 'Sanwer Kisan Samuh', village_id: SANWER })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db.updateTable('farmers').set({ group_id: id }).where('id', '=', member).execute();
    return id;
  }
  const rate = async (id: number) =>
    (
      await db
        .selectFrom('bookings')
        .select('rate_paise')
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
    ).rate_paise;

  test('is used for members only, to the paisa, and never changes a booking already made', async () => {
    const owner = await logInAs('OWNER');
    const member = await addFarmer(manager, 'Member', '7000200001');
    const other = await addFarmer(manager, 'Other', '7000200002');
    const groupId = await group(member.farmerId);
    const agreed = { groupId, rentalTypeId: RENTAL.SEED_DRILL };
    expect((await owner('PUT', '/group-rates', { ...agreed, rupees: '850.50' })).status).toBe(200);

    const first = (await manager('POST', '/bookings', seedDrill(member))).body.id;
    const second = (await manager('POST', '/bookings', seedDrill(other))).body.id;
    expect([await rate(first), await rate(second)]).toEqual([85_050, 90_000]);

    await owner('PUT', '/group-rates', { ...agreed, rupees: '' });
    expect(await rate(first)).toBe(85_050);
    await manager('POST', `/bookings/${first}/cancel`, { reason: 'Booked again' });
    const third = (await manager('POST', '/bookings', seedDrill(member))).body.id;
    expect(await rate(third)).toBe(90_000);
  });

  test('stays the same when the owner changes the normal price, which only new bookings use', async () => {
    const owner = await logInAs('OWNER');
    const member = await addFarmer(manager, 'Member', '7000200001');
    const other = await addFarmer(manager, 'Other', '7000200002');
    const later = await addFarmer(manager, 'Later', '7000200003');
    const agreed = { groupId: await group(member.farmerId), rentalTypeId: RENTAL.SEED_DRILL };
    await owner('PUT', '/group-rates', { ...agreed, rupees: 850 });
    const before = (await manager('POST', '/bookings', seedDrill(other))).body.id;

    const drill = `/rentals/${RENTAL.SEED_DRILL}/price`;
    expect((await manager('PUT', drill, { rupees: 1 })).status).toBe(403);
    for (const rupees of ['', 0, -5, 950.555, 200_000, 'free'])
      expect((await owner('PUT', drill, { rupees })).status).toBe(400);
    expect((await owner('PUT', '/rentals/99/price', { rupees: 950 })).status).toBe(404);
    expect((await owner('PUT', drill, { rupees: '950.50' })).status).toBe(200);

    const forMember = (await manager('POST', '/bookings', seedDrill(member))).body.id;
    const after = (await manager('POST', '/bookings', seedDrill(later))).body.id;
    expect([await rate(before), await rate(forMember), await rate(after)]).toEqual([
      90_000, 85_000, 95_050,
    ]);
  });

  test('only the owner can change it, and the amount must make sense', async () => {
    const owner = await logInAs('OWNER');
    const { farmerId } = await addFarmer(manager, 'Member', '7000200001');
    const input = { groupId: await group(farmerId), rentalTypeId: RENTAL.SEED_DRILL };
    expect((await manager('PUT', '/group-rates', { ...input, rupees: 1 })).status).toBe(403);
    for (const rupees of [0, -5, 850.555, 'free'])
      expect((await owner('PUT', '/group-rates', { ...input, rupees })).status).toBe(400);
  });
});

describe('what everyone can see', () => {
  test('opens without a login: what is free, who comes when, and no phone numbers', async () => {
    await book(7);
    await book(2);
    const { status, body } = await send('GET', `/free?rentalTypeId=${RENTAL.SEED_DRILL}`);
    expect(status).toBe(200);
    expect(body.rows.map((row: { farmer: string }) => row.farmer)).toEqual([
      'Farmer 7',
      'Farmer 2',
    ]);
    expect(body.types).toHaveLength(6);
    expect(body.types.find((one: { code: string }) => one.code === 'SPRAYER').toolsLeft).toBe(25);
    expect(JSON.stringify(body)).not.toMatch(/70002\d{5}|phone/);
  });
});
