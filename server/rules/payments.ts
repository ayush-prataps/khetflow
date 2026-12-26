import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { z } from 'zod';
import { nextReminder } from '@shared/bill.ts';
import { DAY_STARTS, dayOf } from '@shared/days.ts';
import { day, rupees } from '@shared/format.ts';
import type { PayMethod } from '@shared/labels.ts';
import type { paymentInput } from '@shared/schemas.ts';
import { now, today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { billDue, paymentReceived, paymentUndone } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';

/** What one farmer still owes, over all seasons. */
export async function owedBy(tx: Db, farmerId: number) {
  const { owed } = await tx
    .selectFrom('bill_dues')
    .select(sql<number>`coalesce(sum(owed_paise), 0)`.as('owed'))
    .where('farmer_id', '=', farmerId)
    .executeTakeFirstOrThrow();
  return owed;
}

/**
 * Money from a farmer, taken at the office or in the field. The farmer gets a message at once, so
 * cash given to an operator can never be forgotten. The same entry sent twice is saved once.
 */
export async function takePayment(
  user: CurrentUser,
  farmerId: number,
  input: z.output<typeof paymentInput>,
) {
  const leftPaise = await db.transaction().execute(async (tx) => {
    // Two people can take money from the same farmer at the same moment.
    const farmer = await tx
      .selectFrom('farmers')
      .select(['name', 'phone'])
      .where('id', '=', farmerId)
      .forUpdate()
      .executeTakeFirst();
    if (!farmer) throw notFound('farmer');
    const owed = await owedBy(tx, farmerId);
    const known = await tx
      .selectFrom('payments')
      .select('id')
      .where('entry_id', '=', input.entryId)
      .executeTakeFirst();
    if (known) return owed;
    const amount = Math.round(input.rupees * 100);
    if (amount > owed)
      throw invalid({
        rupees: owed ? `${farmer.name} owes only ${rupees(owed)}` : `${farmer.name} owes nothing`,
      });
    await tx
      .insertInto('payments')
      .values({
        farmer_id: farmerId,
        amount_paise: amount,
        method: input.method,
        upi_ref: input.upiRef,
        received_by: user.id,
        received_at: new Date(now().getTime() - input.secondsAgo * 1000),
        entry_id: input.entryId,
      })
      .execute();
    await saveMessages(tx, [
      {
        toPhone: farmer.phone,
        kind: 'PAID',
        body: paymentReceived({
          farmer: farmer.name,
          rupees: rupees(amount),
          method: input.method,
          left: owed === amount ? null : rupees(owed - amount),
        }),
        farmerId,
      },
    ]);
    return owed - amount;
  });
  await sendWaitingMessages();
  return { leftPaise };
}

/**
 * A payment typed wrong. The row stays, and a second one takes the same amount back, so the history
 * shows both. The farmer is told, so money can never disappear quietly.
 */
export async function undoPayment(user: CurrentUser, id: number, reason: string) {
  await db.transaction().execute(async (tx) => {
    const payment = await tx
      .selectFrom('payments as p')
      .innerJoin('farmers as f', 'f.id', 'p.farmer_id')
      .select(['p.farmer_id', 'p.amount_paise', 'p.method', 'p.upi_ref', 'f.name', 'f.phone'])
      .where('p.id', '=', id)
      .where('p.undoes', 'is', null)
      .forUpdate('f')
      .executeTakeFirst();
    if (!payment) throw notFound('payment');
    const { name, phone, ...same } = payment;
    await tx
      .insertInto('payments')
      .values({
        ...same,
        amount_paise: -payment.amount_paise,
        undoes: id,
        received_by: user.id,
        received_at: now(),
        entry_id: randomUUID(),
      })
      .execute();
    await saveMessages(tx, [
      {
        toPhone: phone,
        kind: 'PAYMENT_UNDONE',
        body: paymentUndone({
          farmer: name,
          rupees: rupees(payment.amount_paise),
          left: rupees(await owedBy(tx, payment.farmer_id)),
        }),
        farmerId: payment.farmer_id,
      },
    ]);
    await logActivity(tx, user.id, 'Undid payment', 'payment', id, reason);
  });
  await sendWaitingMessages();
}

/** Every payment as it was typed, and for a wrong one who undid it, when and why. */
export const paymentsOf = (farmerId: number) =>
  db
    .selectFrom('payments as p')
    .innerJoin('users as u', 'u.id', 'p.received_by')
    .leftJoin('activity_log as a', (join) =>
      join
        .onRef('a.entity_id', '=', 'p.id')
        .on('a.entity', '=', 'payment')
        .on('a.action', '=', 'Undid payment'),
    )
    .leftJoin('users as w', 'w.id', 'a.user_id')
    .select(['p.id', 'p.amount_paise', 'p.upi_ref', 'p.received_at', 'u.name as taken_by'])
    .select(['a.at as undone_at', 'w.name as undone_by', 'a.note as undone_because'])
    .select((eb) => eb.ref('p.method').$castTo<PayMethod>().as('method'))
    .where('p.farmer_id', '=', farmerId)
    .where('p.undoes', 'is', null)
    .orderBy('p.received_at')
    .orderBy('p.id')
    .execute();

/** Every bill with what was charged, what is left, and what was said about paying. */
export const billRows = (tx: Db) =>
  tx
    .selectFrom('bill_dues as d')
    .innerJoin('bills as i', 'i.id', 'd.bill_id')
    .innerJoin('farmers as f', 'f.id', 'i.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .select(['i.id', 'i.season', 'i.farmer_id', 'i.promised_on', 'i.reminded_at'])
    .select(['f.name as farmer', 'f.phone', 'v.name as village'])
    .select((eb) => [
      eb.ref('d.charged_paise').$notNull().as('charged_paise'),
      eb.ref('d.owed_paise').$notNull().as('owed_paise'),
      eb.ref('d.first_charge_at').$notNull().as('first_charge_at'),
    ]);

/** Bills with something left to pay, and the day each one is asked for again. */
export async function unpaidBills(tx: Db = db) {
  const rows = await billRows(tx)
    .where('d.owed_paise', '>', 0)
    .orderBy('d.owed_paise', 'desc')
    .orderBy('i.id')
    .execute();
  return rows.map((row) => ({ ...row, remind_on: remindOn(row) }));
}
export type UnpaidBill = Awaited<ReturnType<typeof unpaidBills>>[number];

export const remindOn = (bill: {
  first_charge_at: Date;
  promised_on: string | null;
  reminded_at: Date | null;
}) =>
  nextReminder({
    firstCharge: dayOf(bill.first_charge_at),
    promisedOn: bill.promised_on,
    remindedOn: bill.reminded_at && dayOf(bill.reminded_at),
  });

const unpaidBill = async (tx: Db, id: number) => {
  const bill = (await unpaidBills(tx)).find((one) => one.id === id);
  if (!bill) throw new AppError(409, 'This bill is already paid.');
  return bill;
};

/** Many farmers pay after the crop is sold. No reminder goes out before the day they named. */
export const promise = (user: CurrentUser, id: number, promisedOn: string) =>
  db.transaction().execute(async (tx) => {
    await unpaidBill(tx, id);
    if (promisedOn < today()) throw invalid({ promisedOn: 'This day has already passed' });
    await tx.updateTable('bills').set({ promised_on: promisedOn }).where('id', '=', id).execute();
    await logActivity(tx, user.id, 'Promised to pay', 'bill', id, promisedOn);
  });

/** One person at a time decides who is reminded, so nobody gets the same reminder twice. */
const lockReminders = (tx: Db) =>
  sql`SELECT pg_advisory_xact_lock(hashtext('khetflow reminders'))`.execute(tx);

async function remind(tx: Db, bills: UnpaidBill[]) {
  if (!bills.length) return;
  await tx
    .updateTable('bills')
    .set({ reminded_at: now() })
    .where(
      'id',
      'in',
      bills.map((bill) => bill.id),
    )
    .execute();
  await saveMessages(
    tx,
    bills.map((bill) => ({
      toPhone: bill.phone,
      kind: 'BILL_DUE' as const,
      body: billDue({
        farmer: bill.farmer,
        bill: bill.id,
        season: bill.season,
        rupees: rupees(bill.owed_paise),
      }),
      farmerId: bill.farmer_id,
    })),
  );
}

/** Staff press "Remind now". Once a day is enough. */
export async function remindNow(user: CurrentUser, id: number) {
  await db.transaction().execute(async (tx) => {
    await lockReminders(tx);
    const bill = await unpaidBill(tx, id);
    if (bill.reminded_at && dayOf(bill.reminded_at) === today())
      throw new AppError(409, `${bill.farmer} was already reminded today.`);
    if (bill.promised_on && bill.promised_on > today())
      throw new AppError(409, `${bill.farmer} promised to pay on ${day(bill.promised_on)}.`);
    await remind(tx, [bill]);
    await logActivity(tx, user.id, 'Reminded', 'bill', id);
  });
  await sendWaitingMessages();
}

/** Nobody wants a message about money at night. */
const REMINDERS_START = DAY_STARTS + 3;
const REMINDERS_END = 19;
/** Runs by itself every few minutes. Asks for every bill whose day has come, until it is paid. */
export async function remindUnpaid() {
  const hour = Number(now().toLocaleString('en-GB', { hour: '2-digit', timeZone: 'Asia/Kolkata' }));
  if (hour < REMINDERS_START || hour >= REMINDERS_END) return 0;
  const sent = await db.transaction().execute(async (tx) => {
    await lockReminders(tx);
    const due = (await unpaidBills(tx)).filter((bill) => bill.remind_on <= today());
    await remind(tx, due);
    return due.length;
  });
  if (sent) await sendWaitingMessages();
  return sent;
}
