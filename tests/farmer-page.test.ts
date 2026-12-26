import { beforeEach, describe, expect, test } from 'vitest';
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
const page = async () => (await farmer('GET', '/farmer-page')).body;
const wish = (extra: object = {}) => ({
  rentalTypeId: RENTAL.SEED_DRILL,
  fieldId: mine.fieldId,
  crop: 'WHEAT',
  day: inDays(1),
  ...extra,
});

describe("the farmer's own page", () => {
  test('a farmer books alone, and the office sees it in the calendar at once', async () => {
    const times = await farmer(
      'GET',
      `/farmer-page/times?rentalTypeId=2&fieldId=${mine.fieldId}&from=${inDays(1)}`,
    );
    const { start } = times.body[0].free;
    // Which tractor and operator are free is not the farmer's business.
    expect(Object.keys(times.body[0].free)).toEqual(['start', 'end']);
    expect((await farmer('POST', '/farmer-page/bookings', wish({ start }))).status).toBe(201);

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
    const times = `/farmer-page/times?rentalTypeId=2&fieldId=${other.fieldId}&from=${inDays(1)}`;
    expect((await farmer('GET', times)).status).toBe(404);
    const bookings = '/farmer-page/bookings';
    expect((await farmer('POST', bookings, wish({ fieldId: other.fieldId }))).status).toBe(400);
    expect(
      (await farmer('POST', `${bookings}/${booked.id}/cancel`, { reason: 'Not mine' })).status,
    ).toBe(404);
    // A name sent along is ignored. The booking belongs to whoever is logged in.
    await farmer('POST', bookings, wish({ farmerId: other.farmerId, day: inDays(3) }));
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
