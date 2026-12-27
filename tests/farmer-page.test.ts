import { beforeEach, describe, expect, test } from 'vitest';
import { atHour } from '@shared/days.ts';
import { db } from '../server/db.ts';
import {
  addFarmer,
  inDays,
  logInAs,
  logInAsFarmer,
  RENTAL,
  seedDrill,
  useApp,
  type Person,
} from './helpers.ts';

useApp();
let manager: Person;
let farmer: Person;
let mine: { farmerId: number; fieldId: number };
beforeEach(async () => {
  manager = await logInAs('MANAGER');
  ({ farmer, ...mine } = await logInAsFarmer(manager));
});
/** From and until, in whole or part hours of one day. */
const hours = (from: number, to: number, day = inDays(1)) => ({
  day,
  start: atHour(day, from).toISOString(),
  end: atHour(day, to).toISOString(),
});
const page = async () => (await farmer('GET', '/farmer-page')).body;
const wish = (extra: object = {}) => ({
  rentalTypeId: RENTAL.SEED_DRILL,
  fieldId: mine.fieldId,
  crop: 'WHEAT',
  ...hours(8, 13),
  ...extra,
});

describe("the farmer's own page", () => {
  test('a farmer books alone, and the office sees it in the calendar at once', async () => {
    const { start } = hours(8, 13);
    expect((await farmer('POST', '/farmer-page/bookings', wish())).status).toBe(201);

    expect((await page()).bookings).toMatchObject([
      { code: 'SEED_DRILL', planned_start: start, visit: { operator: 'Test OPERATOR' } },
    ]);
    const { machines } = (await manager('GET', `/calendar?day=${inDays(1)}`)).body;
    expect(machines[0].blocks).toMatchObject([{ farmer: 'Test FARMER', from: start }]);
    const request = await db
      .selectFrom('requests')
      .select(['source', 'taken_by', 'status'])
      .executeTakeFirstOrThrow();
    expect(request).toEqual({ source: 'FARMER_PAGE', taken_by: null, status: 'BOOKED' });
  });

  test("another farmer's field, booking or name cannot be used", async () => {
    const other = await addFarmer(manager, 'Suresh Jat', '7000200002');
    const booked = (await manager('POST', '/bookings', seedDrill(other))).body;
    const bookings = '/farmer-page/bookings';
    expect((await farmer('POST', bookings, wish({ fieldId: other.fieldId }))).status).toBe(400);
    expect(
      (await farmer('POST', `${bookings}/${booked.id}/cancel`, { reason: 'Not mine' })).status,
    ).toBe(404);
    // A name sent along is ignored. The booking belongs to whoever is logged in.
    await farmer('POST', bookings, wish({ farmerId: other.farmerId, ...hours(8, 13, inDays(3)) }));
    expect((await page()).bookings).toHaveLength(1);
    expect(JSON.stringify(await page())).not.toContain('Suresh');
  });

  test('a farmer cancels their own booking until the work starts', async () => {
    const { id } = (await farmer('POST', '/farmer-page/bookings', wish())).body;
    const cancel = () =>
      farmer('POST', `/farmer-page/bookings/${id}/cancel`, { reason: 'Not needed' });
    expect((await cancel()).status).toBe(200);
    expect((await page()).bookings).toEqual([]);
    const again = (await farmer('POST', '/farmer-page/bookings', wish())).body;
    await db
      .updateTable('jobs')
      .set({ status: 'STARTED', meter_start: 1200, started_at: new Date() })
      .where('booking_id', '=', again.id)
      .execute();
    expect(
      (await farmer('POST', `/farmer-page/bookings/${again.id}/cancel`, { reason: 'x' })).status,
    ).toBe(409);
  });

  test('a new time after rain shows by itself', async () => {
    await farmer('POST', '/farmer-page/bookings', wish());
    const before = (await page()).bookings[0].planned_start;
    await manager('POST', '/calendar/rain', { from: inDays(1), until: inDays(2) });
    const after = await page();
    expect(after.bookings[0].planned_start > before).toBe(true);
    expect(after.messages).toHaveLength(2);
  });
});

describe('a farmer chooses from when until when', () => {
  const HARVEST = { rentalTypeId: RENTAL.HARVESTER };
  const book = (extra: object) => farmer('POST', '/farmer-page/bookings', wish(extra));
  /** The only operator harvests for someone else from 8 in the morning. */
  async function fill() {
    const other = await addFarmer(manager, 'Busy Person', '7000200011');
    const order = seedDrill(other, { ...HARVEST, day: inDays(1), start: hours(8, 9).start });
    expect((await manager('POST', '/bookings', order)).status).toBe(201);
  }

  test('more hours than the work needs give the first free time inside them', async () => {
    await fill();
    const { status, body } = await book({ ...HARVEST, ...hours(8, 19) });
    expect(status).toBe(201);
    expect(body.time.start > hours(8, 19).start).toBe(true);
    expect(body.time.end <= hours(8, 19).end).toBe(true);
  });

  test('a busy time shows that day as it is, and a free row can be booked', async () => {
    await fill();
    const { status, body } = await book({ ...HARVEST, ...hours(8, 10) });
    expect([status, body.code, body.instead.day]).toEqual([409, 'NOT_FREE', inDays(1)]);
    const { hours: rows, next, rain } = body.instead;
    expect(rain).toBe(false);
    expect(rows.map((row: { free: boolean }) => row.free)).toContain(false);
    const free = rows.find((row: { free: boolean }) => row.free);
    // Whose work it is and which machine does it is not the farmer's business.
    expect(JSON.stringify(body)).not.toMatch(/Busy|HV-/);
    expect(await db.selectFrom('bookings').select('id').execute()).toHaveLength(1);
    const again = await book({ ...HARVEST, day: inDays(1), start: free.from, end: free.to });
    expect([again.status, again.body.time.start]).toEqual([201, free.from]);
    expect(next > hours(8, 10).start).toBe(true);
  });

  test('the free hours of a day are shown before booking, for own fields only', async () => {
    await fill();
    const day = (fieldId: number, as = farmer) =>
      as(
        'GET',
        `/farmer-page/day?rentalTypeId=${RENTAL.HARVESTER}&fieldId=${fieldId}&from=${inDays(1)}`,
      );
    const { status, body } = await day(mine.fieldId);
    expect(status).toBe(200);
    // The same answer as the refusal gives, so the two can never disagree.
    const refused = await book({ ...HARVEST, ...hours(8, 10) });
    expect(body.hours).toEqual(refused.body.instead.hours);
    expect(body.hours.map((one: { free: boolean }) => one.free)).toContain(true);
    expect(JSON.stringify(body)).not.toMatch(/Busy Person|HV-/);
    const other = await addFarmer(manager, 'Suresh Jat', '7000200002');
    expect((await day(other.fieldId)).status).toBe(404);
  });

  test('a rainy day says so and offers the next dry one', async () => {
    await manager('POST', '/calendar/rain', { from: inDays(1), until: inDays(2) });
    const { status, body } = await book({ ...HARVEST, ...hours(8, 13) });
    expect([status, body.instead.rain]).toEqual([409, true]);
    expect(body.instead.next).toBe(hours(6, 7, inDays(2)).start);
  });

  test('hours that are too short or end on another day are refused', async () => {
    const short = await book(hours(8, 8.5));
    expect([short.status, !!short.body.fields.end]).toEqual([400, true]);
    const { start } = hours(8, 9);
    expect((await book({ day: inDays(1), start, end: hours(6, 9, inDays(2)).end })).status).toBe(
      400,
    );
    expect((await book({ day: inDays(1), start, end: start })).status).toBe(400);
  });
});
