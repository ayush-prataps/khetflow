import { sql } from 'kysely';
import { beforeEach, describe, expect, test } from 'vitest';
import { atHour } from '../shared/plan.ts';
import { db } from '../server/db.ts';
import {
  addFarmer,
  BAROTHA,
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
  const { body } = await manager('POST', '/bookings', seedDrill(family, extra));
  await db
    .updateTable('bookings')
    .set({ asked_at: new Date(Date.now() - (1000 - number) * MINUTE) })
    .where('id', '=', body.id)
    .execute();
  return body.id as number;
}

const preview = async (change: Record<string, string>) =>
  (await manager('GET', `/plan/preview?${new URLSearchParams(change)}`)).body;
async function apply(change: Record<string, string>) {
  const { version } = await preview(change);
  return manager('POST', '/plan', { change, version });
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
    for (let i = 1; i <= 30; i++) ids.push(await book(i));
    const results = await Promise.allSettled(
      ids.map((id, i) => promise(id, new Date(+atHour(TOMORROW, 8) + i * MINUTE), 120)),
    );
    expect(worked(results)).toBe(1);
    expect(await plannedJobs()).toHaveLength(1);
  });

  test('a job too close to drive to is refused, and one with enough time is accepted', async () => {
    const [here, far, farLater] = [
      await book(1),
      await book(2, {}, BAROTHA),
      await book(3, {}, BAROTHA),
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
      pairs.push([await book(i * 2 + 1), await book(i * 2 + 2, {}, BAROTHA)]);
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

describe('planning the queue', () => {
  test('whoever asked first gets the first time, whatever order they were typed in', async () => {
    const last = await book(9);
    const first = await book(1);
    const middle = await book(5);
    expect((await apply({ kind: 'QUEUE' })).status).toBe(200);
    // One operator in this test, so the three jobs follow each other.
    expect((await plannedJobs()).map((job) => job.booking_id)).toEqual([first, middle, last]);
    expect(await brokenPromises()).toBe(0);
  });

  test('twenty families are planned in one action, without a single double promise', async () => {
    await operators(['Bhagwan', 'Chetan', 'Deepak', 'Firoz', 'Govind', 'Hemraj', 'Irfan']);
    for (let i = 1; i <= 20; i++) await book(i, {}, i % 3 ? SANWER : BAROTHA);
    const { status, body } = await apply({ kind: 'QUEUE' });
    expect(status).toBe(200);
    expect(body.moves).toHaveLength(20);
    const jobs = await plannedJobs();
    expect(jobs).toHaveLength(20);
    for (const job of jobs) {
      const hour = (at: Date) => (at.getTime() / 3_600_000 + 5.5) % 24;
      expect(hour(job.planned_start)).toBeGreaterThanOrEqual(6);
      expect(hour(job.planned_end)).toBeLessThanOrEqual(19);
      expect(job.planned_start >= atHour(TOMORROW, 6)).toBe(true);
    }
    expect(await brokenPromises()).toBe(0);
    const { totals } = (await manager('GET', '/bookings')).body;
    expect(totals).toEqual({ NEEDS_TIME: 0, LATER: 0, HAS_TIME: 20, DONE: 0 });
  });

  test('an operator stays with the same tractor all day', async () => {
    await operators(['Bhagwan', 'Chetan', 'Deepak']);
    for (let i = 1; i <= 24; i++) await book(i, {}, i % 3 ? SANWER : BAROTHA);
    await apply({ kind: 'QUEUE' });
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

  test('a missed call answered late goes before all who still wait, but takes no promised time', async () => {
    const promised = await book(5);
    await apply({ kind: 'QUEUE' });
    const [before] = await plannedJobs();
    const stillWaiting = await book(9);
    const rangFirst = await book(1);
    await apply({ kind: 'QUEUE' });
    const jobs = await plannedJobs();
    expect(jobs.map((job) => job.booking_id)).toEqual([promised, rangFirst, stillWaiting]);
    expect(jobs[0]).toEqual(before);
  });

  test('two managers save the same plan, and only one is accepted', async () => {
    await book(1);
    const change = { kind: 'QUEUE' };
    const { version } = await preview(change);
    const results = await Promise.all([
      manager('POST', '/plan', { change, version }),
      manager('POST', '/plan', { change, version }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await plannedJobs()).toHaveLength(1);
  });

  test('a plan is refused if someone books after it was shown', async () => {
    await book(5);
    const change = { kind: 'QUEUE' };
    const { version } = await preview(change);
    await book(1);
    const saved = await manager('POST', '/plan', { change, version });
    expect([saved.status, saved.body.code]).toEqual([409, 'PLAN_CHANGED']);
    expect(await plannedJobs()).toHaveLength(0);
  });

  test('looking at a plan saves nothing', async () => {
    await book(1);
    expect((await preview({ kind: 'QUEUE' })).moves).toHaveLength(1);
    expect(await plannedJobs()).toHaveLength(0);
  });

  test('cancelling a planned booking gives the time back', async () => {
    const id = await book(1);
    await apply({ kind: 'QUEUE' });
    expect((await manager('POST', `/bookings/${id}/cancel`, { reason: 'Not needed' })).status).toBe(
      200,
    );
    expect(await db.selectFrom('calendar_blocks').selectAll().execute()).toHaveLength(0);
    const job = await db.selectFrom('jobs').selectAll().executeTakeFirstOrThrow();
    expect(job).toMatchObject({
      status: 'CALLED_OFF',
      called_off_reason: 'Booking cancelled: Not needed',
    });
  });
});

describe('what to do next', () => {
  const today = async () => (await manager('GET', '/today')).body;

  test('counts bookings that need a time now, and leaves out later ones and tools', async () => {
    await book(1);
    await book(2, { wantedFrom: inDays(7), wantedTo: inDays(8) });
    await book(3, { wantedFrom: inDays(8), wantedTo: inDays(9) });
    const tool = await addFarmer(manager, 'Sprayer', '7000200099');
    const sprayer = { farmerId: tool.farmerId, rentalTypeId: RENTAL.SPRAYER };
    const dates = { wantedFrom: inDays(1), wantedTo: inDays(1) };
    const booked = await manager('POST', '/bookings', { ...sprayer, ...dates });
    expect([booked.status, booked.body.timeGivenFrom]).toEqual([201, null]);

    expect((await today()).needTime).toEqual({ now: 2, later: 1 });
    expect((await manager('GET', '/bookings')).body.totals).toEqual({
      NEEDS_TIME: 2,
      LATER: 1,
      HAS_TIME: 0,
      DONE: 0,
    });
    // The later booking keeps the turn its message gave, though it is alone on its list.
    expect((await manager('GET', '/bookings?list=LATER')).body.rows[0].turn).toBe(3);
    await apply({ kind: 'QUEUE' });
    expect((await today()).needTime).toEqual({ now: 0, later: 1 });
    expect((await manager('GET', '/bookings')).body.totals).toEqual({
      NEEDS_TIME: 0,
      LATER: 1,
      HAS_TIME: 2,
      DONE: 0,
    });
    const tools = await manager('GET', `/bookings?rentalTypeId=${RENTAL.SPRAYER}`);
    expect(tools.body.total).toBe(1);
  });

  test('shows seven days with their jobs and rain', async () => {
    await book(1);
    await apply({ kind: 'QUEUE' });
    await apply({ kind: 'RAIN', from: TOMORROW, until: inDays(3) });
    const { days } = await today();
    expect(days.map((day: { jobs: number }) => day.jobs)).toEqual([0, 0, 0, 1, 0, 0, 0]);
    expect(days.map((day: { rain: boolean }) => day.rain)).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    // Choosing another day of the same week does not shift the days on screen.
    const shown = async (day: string) => (await manager('GET', `/plan?day=${day}`)).body.days;
    expect(await shown(inDays(6))).toEqual(days);
    expect((await shown(inDays(8)))[0].day).toBe(inDays(7));
    expect((await shown(inDays(-1)))[0].day).toBe(inDays(-7));
  });
});

describe('rain', () => {
  const rain = { kind: 'RAIN', from: TOMORROW, until: inDays(3) };

  test('moves every job in one action, in the same order, and keeps the history', async () => {
    for (let i = 1; i <= 4; i++) await book(i);
    await apply({ kind: 'QUEUE' });
    const before = await plannedJobs();
    const { status, body } = await apply(rain);
    expect(status).toBe(200);
    expect(body.moves).toHaveLength(4);
    const after = await plannedJobs();
    expect(after.map((job) => job.booking_id)).toEqual(before.map((job) => job.booking_id));
    expect(after.every((job) => job.planned_start >= atHour(inDays(3), 6))).toBe(true);
    const calledOff = await db
      .selectFrom('jobs')
      .select('called_off_reason')
      .where('status', '=', 'CALLED_OFF')
      .execute();
    expect(calledOff).toEqual(Array(4).fill({ called_off_reason: 'Rain' }));
    expect(await brokenPromises()).toBe(0);
  });

  test('nothing new is planned on a wet day, and a dry day opens again', async () => {
    await apply(rain);
    await book(1);
    expect((await preview({ kind: 'QUEUE' })).moves[0].after.start).toBe(
      atHour(inDays(3), 6).toISOString(),
    );
    await manager('POST', '/plan/rain-over', { day: inDays(2) });
    expect((await preview({ kind: 'QUEUE' })).moves[0].after.start).toBe(
      atHour(inDays(2), 6).toISOString(),
    );
  });

  test('longer rain replaces the first guess', async () => {
    await book(1);
    await apply({ kind: 'QUEUE' });
    await apply(rain);
    expect((await apply({ ...rain, until: inDays(5) })).status).toBe(200);
    const [job] = await plannedJobs();
    expect(job!.planned_start).toEqual(atHour(inDays(5), 6));
    expect(await brokenPromises()).toBe(0);
  });

  test('a day already gone is refused', async () => {
    const answer = await manager(
      'GET',
      `/plan/preview?kind=RAIN&from=${inDays(-1)}&until=${inDays(1)}`,
    );
    expect(answer.status).toBe(400);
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
  const away = (operatorId: number) => ({
    kind: 'LEAVE',
    operatorId: String(operatorId),
    from: TOMORROW,
    to: inDays(2),
  });

  test('another operator takes the job at the same time', async () => {
    await operators(['Second operator']);
    const booking = await book(1);
    await apply({ kind: 'QUEUE' });
    const [before] = await plannedJobs();
    const driver = await driverOf(booking);
    const { body } = await apply(away(driver));
    expect(body).toMatchObject({ moves: [], sameTime: 1 });
    expect(await plannedJobs()).toEqual([before]);
    expect(await driverOf(booking)).not.toBe(driver);
  });

  test('with nobody to take over, the job moves until the operator is back', async () => {
    const booking = await book(1);
    await apply({ kind: 'QUEUE' });
    const driver = await driverOf(booking);
    await apply(away(driver));
    expect((await plannedJobs())[0]!.planned_start).toEqual(atHour(inDays(3), 6));
    expect((await apply(away(driver))).status).toBe(400);
    await manager('POST', '/plan/operator-back', { operatorId: driver, day: inDays(2) });
    const { body } = await manager('GET', `/plan?day=${inDays(2)}`);
    expect(body.operators[0].blocks).toEqual([]);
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

describe('the queue everyone can see', () => {
  test('opens without a login, in the order people asked, with no phone numbers', async () => {
    await book(7);
    await book(2);
    await apply({ kind: 'QUEUE' });
    await book(4);
    await book(1);
    const { status, body } = await send('GET', `/queue?rentalTypeId=${RENTAL.SEED_DRILL}`);
    expect(status).toBe(200);
    expect(body.rows.map((row: { farmer: string }) => row.farmer)).toEqual([
      'Farmer 1',
      'Farmer 2',
      'Farmer 4',
      'Farmer 7',
    ]);
    // Turns count only those still waiting, the same number the booking list shows.
    expect(
      body.rows.map((row: { turn: number; planned_start: string | null }) =>
        row.planned_start ? 'planned' : row.turn,
      ),
    ).toEqual([1, 'planned', 2, 'planned']);
    expect(JSON.stringify(body)).not.toMatch(/70002\d{5}|phone/);
  });
});
