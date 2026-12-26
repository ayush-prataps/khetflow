import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { beforeEach, describe, expect, test } from 'vitest';
import { asIfAt } from '../db/seed/finished.ts';
import { today } from '../server/clock.ts';
import { db } from '../server/db.ts';
import { remindUnpaid } from '../server/rules/payments.ts';
import { addDays, atHour } from '../shared/days.ts';
import {
  addJob,
  DRILL,
  inDays,
  JPEG,
  logInAs,
  logInAsFarmer,
  OPERATOR,
  PNG,
  RENTAL,
  TRACTOR,
  useApp,
  type Person,
} from './helpers.ts';

useApp();

let owner: Person;
let manager: Person;
let operator: Person;
let photoFileId: number;
let signatureFileId: number;
beforeEach(async () => {
  [owner, manager, operator] = await Promise.all([
    logInAs('OWNER'),
    logInAs('MANAGER'),
    logInAs('OPERATOR'),
  ]);
  photoFileId = (await operator('POST', '/my/photos', JPEG)).body.id;
  signatureFileId = (await operator('POST', '/my/signatures', PNG)).body.id;
});

/** A signed job. By the hour it is ₹1,000 for each hour worked, by the acre ₹900. */
async function work({
  engine = 5.4,
  stuckHours = 0,
  acres = 3,
  meterStart = 1200,
  shownAmountPaise = Math.round((engine - stuckHours) * 100_000),
  ...options
}: {
  engine?: number;
  stuckHours?: number;
  acres?: number;
  meterStart?: number;
  shownAmountPaise?: number;
} & Parameters<typeof addJob>[1] = {}) {
  const job = await addJob(manager, options);
  expect((await operator('POST', `/my/jobs/${job.id}/start`, { meterStart })).status).toBe(200);
  const done = await operator('POST', `/my/jobs/${job.id}/finish`, {
    meterStart,
    meterEnd: Math.round((meterStart + engine) * 10) / 10,
    acres,
    stuckHours,
    photoFileId,
    signatureFileId,
    answer: 'AGREED',
    signerName: 'Ramesh Patidar',
    shownAmountPaise,
  });
  expect(done.body).toEqual({ ok: true });
  return job;
}
const cash = (rupees: number, extra: object = {}) => ({
  entryId: randomUUID(),
  rupees,
  method: 'CASH',
  ...extra,
});
const pay = (farmerId: number, input: object) =>
  manager('POST', `/farmers/${farmerId}/payments`, input);
const bill = async (id = 2001) => (await manager('GET', `/bills/${id}`)).body;
const messages = async (kind: string) =>
  (await db.selectFrom('messages').select(['kind', 'body']).orderBy('id').execute()).filter(
    (message) => message.kind === kind,
  );

describe('payments', () => {
  test('a part payment leaves the rest: ₹2,000 of ₹5,400 leaves ₹3,400', async () => {
    const { farmerId } = await work();
    expect(await bill()).toMatchObject({ charged_paise: 540_000, owed_paise: 540_000 });
    const paid = await pay(farmerId, cash(2000));
    expect([paid.status, paid.body]).toEqual([201, { leftPaise: 340_000 }]);
    expect(await bill()).toMatchObject({
      charged_paise: 540_000,
      owed_paise: 340_000,
      payments: [{ amount_paise: 200_000, method: 'CASH', taken_by: 'Test MANAGER' }],
    });
    const [receipt] = await messages('PAID');
    expect(receipt!.body).toContain('₹2,000');
    expect(receipt!.body).toContain('₹3,400');
  });

  test('more than is owed is refused, and nothing is saved', async () => {
    const { farmerId } = await work();
    expect((await pay(farmerId, cash(5401))).body.fields).toEqual({
      rupees: 'Ramesh Patidar owes only ₹5,400',
    });
    await pay(farmerId, cash(5400));
    expect((await pay(farmerId, cash(1))).status).toBe(400);
    expect((await bill()).payments).toHaveLength(1);
  });

  test('the same entry sent twice is saved once, also at the same moment', async () => {
    const { farmerId } = await work();
    const entry = cash(2000);
    const answers = await Promise.all([pay(farmerId, entry), pay(farmerId, entry)]);
    expect(answers.map((answer) => answer.body.leftPaise)).toEqual([340_000, 340_000]);
    expect((await bill()).payments).toHaveLength(1);
    expect(await messages('PAID')).toHaveLength(1);
  });

  test('two people taking everything at once cannot take it twice', async () => {
    const { farmerId } = await work();
    const answers = await Promise.all([1, 2, 3].map(() => pay(farmerId, cash(5400))));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 400, 400]);
    expect((await bill()).owed_paise).toBe(0);
  });

  test('a UPI payment needs its 12 digits, and the same digits count only once', async () => {
    const { farmerId } = await work();
    const upi = (upiRef: string) => pay(farmerId, cash(500, { method: 'UPI', upiRef }));
    expect((await upi('12345')).body.fields.upiRef).toContain('12 digits');
    expect((await upi('5361 2345 6789')).status).toBe(201);
    const again = await upi('536123456789');
    expect([again.status, again.body.message]).toEqual([
      409,
      'This UPI number was already saved for another payment.',
    ]);
    // The number was typed first, then the farmer paid in cash after all.
    expect((await pay(farmerId, cash(500, { upiRef: '536100000000' }))).status).toBe(201);
    expect((await bill()).owed_paise).toBe(440_000);
  });

  test('the bill of the older season is paid first', async () => {
    const job = await work();
    const old = await db
      .insertInto('bills')
      .values({ farmer_id: job.farmerId, season: 'Kharif 2025' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const next = await addJob(manager, { farmer: job, from: 10, to: 11 });
    await db
      .insertInto('khata_entries')
      .values({
        bill_id: old.id,
        job_id: next.id,
        kind: 'JOB',
        unit: 'HOUR',
        quantity: 1,
        rate_paise: 100_000,
        amount_paise: 100_000,
      })
      .execute();
    await pay(job.farmerId, cash(5900));
    expect([(await bill()).owed_paise, (await bill(old.id)).owed_paise]).toEqual([0, 50_000]);
  });

  test('the operator takes money for their own job only', async () => {
    const job = await work();
    const paid = await operator('POST', `/my/jobs/${job.id}/payment`, cash(400));
    expect(paid.body).toMatchObject({ leftPaise: 500_000 });
    expect((await bill()).payments).toMatchObject([{ taken_by: 'Test OPERATOR' }]);
    const notSigned = await addJob(manager, { from: 10, to: 11 });
    await db
      .updateTable('calendar_blocks')
      .set({ operator_id: 1 })
      .where('job_id', '=', notSigned.id)
      .where('operator_id', 'is not', null)
      .execute();
    expect((await operator('POST', `/my/jobs/${notSigned.id}/payment`, cash(1))).status).toBe(404);
  });

  test('the farmer sees what is left on their own phone', async () => {
    const { farmer, ...family } = await logInAsFarmer(manager);
    await work({ farmer: family });
    await pay(family.farmerId, cash(2000));
    expect((await farmer('GET', '/farmer-page')).body.bill).toMatchObject({ owed_paise: 340_000 });
  });

  test('money that was saved can never be changed or removed', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(2000));
    await owner('POST', `/business/pay/${OPERATOR}`, { rupees: 100 });
    for (const change of [
      sql`UPDATE payments SET amount_paise = 1`,
      sql`DELETE FROM payments`,
      sql`UPDATE operator_payouts SET amount_paise = 1`,
      sql`DELETE FROM operator_payouts`,
    ])
      await expect(change.execute(db)).rejects.toThrow('cannot be changed');
  });
});

describe('a payment that was typed wrong', () => {
  const undo = (id: number, reason = 'Wrong amount') =>
    manager('POST', `/payments/${id}/undo`, { reason });
  const upi = { method: 'UPI', upiRef: '536123456789' };

  test('is taken back, stays in the list with the reason, and the farmer is told', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(5000));
    expect((await undo(1, ' ')).status).toBe(400);
    expect((await undo(1)).status).toBe(200);
    expect(await bill()).toMatchObject({
      owed_paise: 540_000,
      payments: [
        { amount_paise: 500_000, undone_by: 'Test MANAGER', undone_because: 'Wrong amount' },
      ],
    });
    const [message] = await messages('PAYMENT_UNDONE');
    expect(message!.body).toContain('₹5,000');
    expect(message!.body).toContain('अब ₹5,400 बाकी');
    await pay(farmerId, cash(500));
    expect((await bill()).owed_paise).toBe(490_000);
  });

  test('can be undone only once, also when two people press at the same moment', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(5000));
    const both = await Promise.all([undo(1), undo(1)]);
    expect(both.map((one) => one.status).sort()).toEqual([200, 409]);
    expect((await undo(1)).body.message).toBe('This payment was already undone.');
    // The row that takes money back is not a payment itself.
    const rows = await db.selectFrom('payments').select(['id', 'undoes']).orderBy('id').execute();
    expect(rows).toHaveLength(2);
    expect((await undo(rows[1]!.id)).status).toBe(404);
    expect((await bill()).owed_paise).toBe(540_000);
  });

  test('frees its UPI number, so the right amount can be typed with it', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(5000, upi));
    expect((await pay(farmerId, cash(400, upi))).status).toBe(409);
    await undo(1);
    const again = await Promise.all([1, 2].map(() => pay(farmerId, cash(500, upi))));
    expect(again.map((one) => one.status).sort()).toEqual([201, 409]);
    expect((await bill()).owed_paise).toBe(490_000);
  });

  test('never counts as money received, on any day', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(5000));
    await pay(farmerId, cash(400));
    await undo(1);
    for (const period of ['TODAY', 'SEASON'])
      expect((await owner('GET', `/business/numbers?period=${period}`)).body).toMatchObject({
        received: { cashPaise: 40_000, upiPaise: 0 },
        owedPaise: 500_000,
      });
  });

  test('the database refuses an undo that does not match its payment', async () => {
    const { farmerId } = await work();
    await pay(farmerId, cash(5000));
    const add = (extra: object) =>
      db
        .insertInto('payments')
        .values({
          farmer_id: farmerId,
          amount_paise: -500_000,
          method: 'CASH',
          received_by: 2,
          entry_id: randomUUID(),
          undoes: 1,
          ...extra,
        })
        .execute();
    await expect(add({ amount_paise: -500_001 })).rejects.toThrow('must match');
    await expect(add({ method: 'UPI', upi_ref: '536123456789' })).rejects.toThrow('must match');
    await expect(add({ undoes: null })).rejects.toThrow('only_undo_is_below_zero');
  });
});

describe('reminders', () => {
  const at = (day: string, hour = 10) => asIfAt(atHour(day, hour), remindUnpaid);
  const later = (days: number) => addDays(today(), days);

  test('start after 15 days, repeat each week, and stop when the bill is paid', async () => {
    const { farmerId } = await work();
    expect(await at(later(14))).toBe(0);
    expect(await at(later(15))).toBe(1);
    expect(await at(later(15), 12)).toBe(0);
    expect(await at(later(21))).toBe(0);
    expect(await at(later(22))).toBe(1);
    await pay(farmerId, cash(5400));
    expect(await at(later(29))).toBe(0);
    const sent = await messages('BILL_DUE');
    expect(sent).toHaveLength(2);
    expect(sent[0]!.body).toContain('₹5,400');
  });

  test('wait for the day the farmer promised, and never go out at night', async () => {
    await work();
    const promise = (promisedOn: string) => manager('PUT', '/bills/2001/promise', { promisedOn });
    expect((await promise(inDays(-1))).status).toBe(400);
    expect((await promise(later(40))).status).toBe(200);
    expect(await at(later(20))).toBe(0);
    expect((await manager('POST', '/bills/2001/remind')).status).toBe(409);
    expect([await at(later(40), 6), await at(later(40), 21)]).toEqual([0, 0]);
    expect(await at(later(40))).toBe(1);
  });

  test('are sent once, even when two go out at the same moment', async () => {
    await work();
    const sent = await asIfAt(atHour(later(15), 10), () =>
      Promise.all([remindUnpaid(), remindUnpaid()]),
    );
    expect(sent.sort()).toEqual([0, 1]);
  });

  test('staff can remind once a day, and not for a paid bill', async () => {
    const { farmerId } = await work();
    const remind = async () => (await manager('POST', '/bills/2001/remind')).status;
    expect([await remind(), await remind()]).toEqual([200, 409]);
    await pay(farmerId, cash(5400));
    expect((await manager('POST', '/bills/2001/remind')).body.message).toBe(
      'This bill is already paid.',
    );
  });
});

describe("the owner's numbers", () => {
  const numbers = async (period = 'SEASON') =>
    (await owner('GET', `/business/numbers?period=${period}`)).body;
  const machine = async (id: number, period?: string) =>
    (await numbers(period)).machines.find((one: { id: number }) => one.id === id);

  test('match a day worked out by hand', async () => {
    // Rotavator: 3.5 engine hours, 1 stuck. Earns 2.5 x ₹1,000 = ₹2,500. Pay 3.5 x ₹100 = ₹350.
    const first = await work({ engine: 3.5, stuckHours: 1 });
    // Seed drill: 3 acres x ₹900 = ₹2,700, half for the tractor and half for the drill.
    // Pay 2 x ₹100 = ₹200, shared the same way.
    await work({
      rental: RENTAL.SEED_DRILL,
      from: 10,
      to: 12,
      engine: 2,
      meterStart: 1203.5,
      shownAmountPaise: 270_000,
    });
    // 20 litres x ₹93 = ₹1,860
    await operator('POST', `/my/jobs/${first.id}/diesel`, { entryId: randomUUID(), litres: 20 });
    await pay(first.farmerId, cash(1000));

    expect(await machine(TRACTOR)).toMatchObject({
      incomePaise: 385_000,
      dieselPaise: 186_000,
      payPaise: 45_000,
      upkeepPaise: 0,
      leftPaise: 154_000,
      hours: 5.5,
      daysWorked: 1,
    });
    expect(await machine(DRILL)).toMatchObject({
      incomePaise: 135_000,
      payPaise: 10_000,
      leftPaise: 125_000,
    });
    const all = await numbers('TODAY');
    expect(all).toMatchObject({
      days: 1,
      incomePaise: 520_000,
      costPaise: 241_000,
      leftPaise: 279_000,
      received: { cashPaise: 100_000, upiPaise: 0 },
      owedPaise: 420_000,
      villages: [{ village: 'Sanwer', owedPaise: 420_000 }],
    });
    expect(all.machines.filter((one: { daysWorked: number }) => one.daysWorked)).toHaveLength(2);
  });

  test('work the farmer has not signed for is a cost, but not yet income', async () => {
    const job = await addJob(manager);
    await operator('POST', `/my/jobs/${job.id}/start`, { meterStart: 1200 });
    await operator('POST', `/my/jobs/${job.id}/finish`, {
      meterStart: 1200,
      meterEnd: 1202,
      acres: 2,
      stuckHours: 0,
      photoFileId,
      answer: 'NOT_HERE',
      shownAmountPaise: 200_000,
    });
    expect(await numbers()).toMatchObject({ incomePaise: 0, costPaise: 20_000, notConfirmed: 1 });
  });

  test('a new diesel price or pay leaves the past as it was', async () => {
    const job = await work({ engine: 2 });
    const fill = () =>
      operator('POST', `/my/jobs/${job.id}/diesel`, { entryId: randomUUID(), litres: 10 });
    await fill();
    await owner('PUT', '/business/diesel-price', { rupees: 100 });
    await owner('PUT', `/business/pay/${OPERATOR}/rate`, { rupees: 150 });
    expect(await machine(TRACTOR)).toMatchObject({ dieselPaise: 93_000, payPaise: 20_000 });
    await fill();
    await work({ engine: 2, meterStart: 1202, from: 10, to: 12 });
    expect(await machine(TRACTOR)).toMatchObject({ dieselPaise: 193_000, payPaise: 50_000 });
  });

  test('can be taken away as a spreadsheet', async () => {
    await work();
    const sheet = await owner('GET', '/business/sheet?period=SEASON');
    expect(sheet.headers.get('content-disposition')).toMatch(/attachment; filename=khetflow-.*csv/);
    expect(sheet.body).toContain('Sanwer,Ramesh Patidar,2001,5400,');
  });
});

describe('money that goes out', () => {
  const mine = async () =>
    (await owner('GET', '/business/pay')).body.find((one: { id: number }) => one.id === OPERATOR);
  const payOut = (rupees: number) => owner('POST', `/business/pay/${OPERATOR}`, { rupees });

  test('an operator is paid for the hours on the meter, less what they already got', async () => {
    await work({ engine: 3.5, stuckHours: 1 });
    expect(await mine()).toMatchObject({ hours: 3.5, earned_paise: 35_000, left_paise: 35_000 });
    expect((await payOut(200)).status).toBe(200);
    expect(await mine()).toMatchObject({ paid_paise: 20_000, left_paise: 15_000 });
    expect((await payOut(151)).body.fields).toEqual({ rupees: 'Only ₹150 is left to pay' });
    const both = await Promise.all([payOut(150), payOut(150)]);
    expect(both.map((one) => one.status).sort()).toEqual([200, 400]);
  });

  test('an EMI is marked once, and an unpaid one is overdue the day after', async () => {
    const loan = {
      machineId: 4,
      lender: 'State Bank of India',
      rupees: 18_500,
      firstDue: inDays(-1),
      months: 3,
    };
    const { id } = (await owner('POST', '/business/loans', loan)).body;
    expect((await owner('POST', '/business/loans', loan)).status).toBe(409);
    const list = async () => (await owner('GET', '/business/loans')).body[0];
    expect(await list()).toMatchObject({
      paid: 0,
      total: 3,
      overdue: 1,
      overdue_paise: 1_850_000,
      next_due_on: inDays(-1),
    });
    const paid = () => owner('POST', `/business/loans/${id}/paid`, { dueOn: inDays(-1) });
    expect([(await paid()).status, (await paid()).status]).toEqual([200, 409]);
    expect(await list()).toMatchObject({ paid: 1, overdue: 0 });
  });

  test('a subsidy claim moves one step at a time, up to the money', async () => {
    const claim = { machineId: 17, rupees: 2_450_000, percent: 40, appliedOn: inDays(-75) };
    expect(
      (await owner('POST', '/business/claims', { ...claim, appliedOn: inDays(1) })).status,
    ).toBe(400);
    const { id } = (await owner('POST', '/business/claims', claim)).body;
    expect((await owner('POST', '/business/claims', claim)).status).toBe(409);
    const move = async (stage: string) =>
      (await owner('PUT', `/business/claims/${id}/stage`, { stage })).status;
    expect(await move('APPROVED')).toBe(409);
    for (const stage of ['INSPECTED', 'APPROVED', 'RECEIVED']) expect(await move(stage)).toBe(200);
    expect((await owner('GET', '/business/claims')).body).toMatchObject([
      { amount_paise: 98_000_000, stage: 'RECEIVED', next: null, received_on: today() },
    ]);
  });
});
