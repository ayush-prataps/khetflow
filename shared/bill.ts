// When an unpaid bill is asked for again, used by the server and shown to the office.
import { addDays } from './days.ts';

/** Without a promise, a farmer has this long before the first reminder. */
const DAYS_TO_PAY = 15;
const REMIND_EVERY = 7;

/** All days as 'YYYY-MM-DD'. A promise is respected: nobody is asked before the day they named. */
export function nextReminder(bill: {
  firstCharge: string;
  promisedOn: string | null;
  remindedOn: string | null;
}) {
  if (!bill.remindedOn) return bill.promisedOn ?? addDays(bill.firstCharge, DAYS_TO_PAY);
  const weekLater = addDays(bill.remindedOn, REMIND_EVERY);
  return bill.promisedOn && bill.promisedOn > weekLater ? bill.promisedOn : weekLater;
}
