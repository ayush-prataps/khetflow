import { beforeEach, describe, expect, test } from 'vitest';
import { asIfAt } from '../db/seed/finished.ts';
import { atHour } from '../shared/days.ts';
import { today } from '../server/clock.ts';
import { db } from '../server/db.ts';
import { giveTool } from '../server/rules/tools.ts';
import { addFarmer, inDays, logInAs, RENTAL, useApp, type Person } from './helpers.ts';

useApp();
const MANAGER = { id: 2, name: 'Test MANAGER', role: 'MANAGER' as const };
/** The first of the 10 water pumps comes after the 25 sprayers. */
const PUMP = 26;
let manager: Person;
let phones = 0;
beforeEach(async () => {
  manager = await logInAs('MANAGER');
});

const farmer = (name = 'Ramesh Patidar') =>
  addFarmer(manager, name, String(7000200000 + ++phones)).then((one) => one.farmerId);
const give = (who: object, toolId = PUMP, dueOn = inDays(2)) =>
  manager('POST', '/tools/give', { ...who, toolId, condition: 'GOOD', dueOn });
const book = async (farmerId: number) =>
  (
    await manager('POST', '/bookings', {
      farmerId,
      rentalTypeId: RENTAL.WATER_PUMP,
      day: today(),
      until: inDays(2),
    })
  ).body;
/** Went out some days ago and was due two days later. */
function outSince(farmerId: number, days: number, toolId = PUMP) {
  const dueOn = inDays(2 - days);
  return asIfAt(atHour(inDays(-days), 9), () =>
    giveTool(MANAGER, { farmerId, toolId, condition: 'GOOD', dueOn }),
  );
}
const takeBack = (id: number, shownPaise: number, extra: object = {}) =>
  manager('POST', `/tool-rentals/${id}/take-back`, {
    condition: 'GOOD',
    damageRupees: 0,
    damageNote: '',
    shownPaise,
    ...extra,
  });
const lines = () =>
  db
    .selectFrom('khata_entries')
    .select(['kind', 'unit', 'quantity', 'amount_paise'])
    .orderBy('id')
    .execute();
/** Leaves this many pumps at the office, the rest are out for repair. */
const keepPumps = (left: number) =>
  db
    .updateTable('tools')
    .set({ condition: 'DAMAGED' })
    .where('rental_type_id', '=', RENTAL.WATER_PUMP)
    .where('id', '>=', PUMP + left)
    .execute();

describe('giving a tool', () => {
  test('takes a deposit, and the same tool is never with two farmers', async () => {
    const [one, two] = [await farmer(), await farmer('Suresh Jat')];
    const both = await Promise.all([give({ farmerId: one }), give({ farmerId: two })]);
    expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const { out, depositsPaise } = (await manager('GET', '/tools')).body;
    expect(out).toMatchObject([{ tag: 'WP-01', deposit_paise: 100_000, late_days: 0 }]);
    expect(depositsPaise).toBe(100_000);
    // A deposit is not income, so nothing is on any bill yet.
    expect(await lines()).toEqual([]);
  });

  test('the last ones go to whoever asked first', async () => {
    await keepPumps(1);
    const [first, second, walkIn] = [await farmer('First'), await farmer('Second'), await farmer()];
    const [one, two] = [await book(first), await book(second)];
    expect([one.turn, two.turn]).toEqual([1, 2]);
    expect((await give({ bookingId: two.id })).body.message).toContain('Others asked before');
    expect((await give({ farmerId: walkIn })).body.message).toContain('promised');
    const { waiting } = (await manager('GET', '/tools')).body;
    expect(waiting.map((row: { canCollect: boolean }) => row.canCollect)).toEqual([true, false]);
    expect((await give({ bookingId: one.id })).status).toBe(201);
  });

  test('nobody gets a second tool while one is late', async () => {
    const late = await farmer();
    await outSince(late, 5);
    const answer = await give({ farmerId: late }, 1);
    expect([answer.status, answer.body.code]).toEqual([409, 'TOOL_LATE']);
    expect(answer.body.message).toContain('3 days late');
  });

  test('a damaged tool stays here until it is repaired', async () => {
    await keepPumps(0);
    const who = { farmerId: await farmer() };
    expect((await give(who)).status).toBe(409);
    expect((await manager('POST', `/tools/${PUMP}/repaired`)).status).toBe(200);
    expect((await give(who)).status).toBe(201);
  });
});

describe('taking a tool back', () => {
  test('charges late days by itself, and gives the deposit back', async () => {
    const { id } = await outSince(await farmer(), 5);
    expect((await takeBack(id, 60_000)).status).toBe(409);
    const back = await takeBack(id, 150_000);
    expect(back.body).toMatchObject({ days: 2, lateDays: 3, refundPaise: 100_000 });
    expect(await lines()).toEqual([
      { kind: 'TOOL_RENT', unit: 'DAY', quantity: 2, amount_paise: 60_000 },
      { kind: 'TOOL_LATE', unit: 'DAY', quantity: 3, amount_paise: 90_000 },
    ]);
    expect((await takeBack(id, 150_000)).status).toBe(409);
    expect(await lines()).toHaveLength(2);
  });

  test('takes damage out of the deposit first, and only the rest goes on the bill', async () => {
    const { id } = await outSince(await farmer(), 2);
    const damage = { condition: 'DAMAGED', damageRupees: 1300, damageNote: 'Cracked tank' };
    expect((await takeBack(id, 90_000, { ...damage, damageNote: '' })).status).toBe(400);
    const { body } = await takeBack(id, 90_000, damage);
    expect(body).toMatchObject({ refundPaise: 0, extraDamagePaise: 30_000 });
    expect(await lines()).toMatchObject([
      { kind: 'TOOL_RENT', amount_paise: 60_000 },
      { kind: 'TOOL_DAMAGE', unit: 'ONCE', amount_paise: 30_000 },
    ]);
    const bill = (await manager('GET', `/bills/${body.billId}`)).body;
    expect(bill).toMatchObject({ charged_paise: 90_000, owed_paise: 90_000 });
    expect(bill.lines[0]).toMatchObject({ tag: 'WP-01', damage_note: 'Cracked tank' });
    const { types } = (await manager('GET', '/tools')).body;
    expect(types[1].damaged).toEqual([{ id: PUMP, tag: 'WP-01' }]);
  });

  test('a late farmer is reminded in Hindi once a day, others not at all', async () => {
    const late = await outSince(await farmer(), 5);
    const inTime = await outSince(await farmer('Suresh'), 1, PUMP + 1);
    const remind = async (id: number) =>
      (await manager('POST', `/tool-rentals/${id}/remind`)).status;
    expect([await remind(late.id), await remind(late.id), await remind(inTime.id)]).toEqual([
      200, 409, 409,
    ]);
    const [message] = (await manager('GET', '/messages')).body.rows;
    expect(message.body).toContain('WP-01');
  });
});
