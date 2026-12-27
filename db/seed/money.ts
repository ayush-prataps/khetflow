import { randomUUID } from 'node:crypto';
import { addDays, addMonths, atHour, dayOf } from '@shared/days.ts';
import type { ClaimStage, PayMethod } from '@shared/labels.ts';
import { now, today } from '../../server/clock.ts';
import { db } from '../../server/db.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import {
  addClaim,
  addLoan,
  emiPaid,
  moveClaim,
  subsidyClaims,
} from '../../server/rules/money-out.ts';
import { promise, remindUnpaid, takePayment, unpaidBills } from '../../server/rules/payments.ts';
import { asIfAt } from './finished.ts';
import { STORY_FARMERS } from './people.ts';

/** How farmers pay, over and over: most pay soon, some pay a part, some wait for the mandi. */
const HABITS: { pays: number; method?: PayMethod; promisesIn?: number }[] = [
  { pays: 1, method: 'CASH' },
  { pays: 1, method: 'UPI' },
  { pays: 0.4, method: 'CASH', promisesIn: 9 },
  { pays: 1, method: 'CASH' },
  { pays: 0 },
  { pays: 1, method: 'UPI' },
  { pays: 0, promisesIn: 20 },
];
const REMINDERS_SINCE = 45;

/** Cash, UPI, part payments and promises, and the weekly reminders the app would have sent. */
export async function addPayments(manager: CurrentUser) {
  const pay = (farmerId: number, rupees: number, method: PayMethod, number: number) =>
    takePayment(manager, farmerId, {
      entryId: randomUUID(),
      rupees,
      method,
      upiRef: method === 'UPI' ? String(536_100_000_000 + number * 7919) : null,
      secondsAgo: 0,
    });
  const bills = (await unpaidBills())
    .filter((bill) => bill.farmer_id <= STORY_FARMERS)
    .sort((a, b) => a.id - b.id);
  for (const [i, bill] of bills.entries()) {
    const isRamesh = bill.farmer_id === 1;
    const firstDay = dayOf(bill.first_charge_at);
    // Whoever got their bill in the last days has not paid yet. Ramesh gave a part of it in cash.
    if (firstDay > addDays(today(), -5) && !isRamesh) continue;
    const habit = isRamesh ? { pays: 0.4, method: 'CASH' as const } : HABITS[i % HABITS.length]!;
    const { promisesIn, method, pays } = { promisesIn: undefined, ...habit };
    const at = atHour(addDays(firstDay, 1 + (i % 4)), 11 + (i % 6));
    await asIfAt(new Date(Math.min(+at, +now() - 3_600_000)), async () => {
      const rupees = bill.owed_paise / 100;
      if (method)
        await pay(
          bill.farmer_id,
          pays === 1 ? rupees : Math.round(rupees * pays * 0.01) * 100,
          method,
          i,
        );
    });
    if (promisesIn)
      await asIfAt(atHour(addDays(today(), -4), 12), () =>
        promise(manager, bill.id, addDays(today(), promisesIn)),
      );
  }
  for (let ago = REMINDERS_SINCE; ago > 0; ago--)
    await asIfAt(atHour(addDays(today(), -ago), 9), remindUnpaid);
}

/** machine, bank, EMI in rupees, months since the first one, how many in all, how many are overdue */
const LOANS: [string, string, number, number, number, number][] = [
  ['TR-4', 'State Bank of India', 18_500, 8, 60, 1],
  ['TR-7', 'Mahindra Finance', 16_200, 14, 48, 0],
  ['HV-2', 'Bank of Baroda', 41_000, 2, 72, 0],
];
const CLAIM_SO_FAR: ClaimStage[] = ['INSPECTED', 'APPROVED'];

/** Three loans, one with an EMI that was missed, and the 40% claim for the new harvester. */
export async function addLoansAndSubsidy(owner: CurrentUser) {
  const machines = await db.selectFrom('machines').select(['id', 'code']).execute();
  const idOf = (code: string) => machines.find((machine) => machine.code === code)!.id;
  for (const [i, [code, lender, rupees, since, months, overdue]] of LOANS.entries()) {
    // The 5th, 6th and 7th of the month.
    const firstDue = addMonths(`${today().slice(0, 8)}0${5 + i}`, -since);
    const loan = await addLoan(owner, {
      machineId: idOf(code),
      lender,
      rupees,
      firstDue,
      months,
    });
    const past = Array.from({ length: since + 1 }, (_, n) => addMonths(firstDue, n)).filter(
      (due) => due < today(),
    );
    for (const due of past.slice(0, past.length - overdue))
      await asIfAt(atHour(due, 12), () => emiPaid(owner, loan.id, due));
  }
  await asIfAt(atHour(addDays(today(), -75), 12), () =>
    addClaim(owner, {
      machineId: idOf('HV-2'),
      rupees: 2_450_000,
      percent: 40,
      appliedOn: today(),
    }),
  );
  const [claim] = await subsidyClaims();
  for (const [i, stage] of CLAIM_SO_FAR.entries())
    await asIfAt(atHour(addDays(today(), -45 + i * 25), 12), () =>
      moveClaim(owner, claim!.id, stage),
    );
}
