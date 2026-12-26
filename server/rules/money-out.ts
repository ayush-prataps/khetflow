import { jsonArrayFrom } from 'kysely/helpers/postgres';
import type { z } from 'zod';
import { addMonths } from '@shared/days.ts';
import { rupees as inRupees } from '@shared/format.ts';
import { payFor } from '@shared/job.ts';
import { CLAIM_STAGES, type ClaimStage } from '@shared/labels.ts';
import type { claimInput, loanInput } from '@shared/schemas.ts';
import { today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';

// What the owner pays: operators and loan EMIs. And what the government still has to pay us.

const paise = (rupees: number) => Math.round(rupees * 100);

/** Hours from the hour meter times the pay of that day, less what was already paid. */
export async function operatorPay(tx: Db = db, only?: number) {
  let people = tx
    .selectFrom('users as u')
    .select(['u.id', 'u.name', 'u.phone', 'u.active', 'u.pay_per_hour_paise'])
    .select((eb) => [
      jsonArrayFrom(
        eb
          .selectFrom('jobs as j')
          .innerJoin('calendar_blocks as c', 'c.job_id', 'j.id')
          .select(['j.meter_start', 'j.meter_end', 'j.pay_per_hour_paise'])
          .whereRef('c.operator_id', '=', 'u.id')
          .where('j.finished_at', 'is not', null),
      ).as('jobs'),
      jsonArrayFrom(
        eb
          .selectFrom('operator_payouts as p')
          .select(['p.amount_paise', 'p.paid_on'])
          .whereRef('p.operator_id', '=', 'u.id')
          .orderBy('p.id', 'desc'),
      ).as('payouts'),
    ])
    .where('u.role', '=', 'OPERATOR')
    .orderBy('u.name');
  if (only) people = people.where('u.id', '=', only);
  return (await people.execute())
    .map(({ jobs, payouts, ...person }) => {
      const hoursOf = (job: (typeof jobs)[number]) =>
        Math.round((job.meter_end! - job.meter_start!) * 100) / 100;
      const earned = jobs.reduce(
        (sum, job) => sum + payFor(hoursOf(job), job.pay_per_hour_paise!),
        0,
      );
      const paid = payouts.reduce((sum, payout) => sum + payout.amount_paise, 0);
      return {
        ...person,
        hours: Math.round(jobs.reduce((sum, job) => sum + hoursOf(job), 0) * 10) / 10,
        earned_paise: earned,
        paid_paise: paid,
        left_paise: earned - paid,
        last_paid_on: payouts[0]?.paid_on ?? null,
      };
    })
    .filter((person) => person.active || person.left_paise > 0);
}

export const payOperator = (owner: CurrentUser, id: number, rupees: number) =>
  db.transaction().execute(async (tx) => {
    await tx.selectFrom('users').select('id').where('id', '=', id).forUpdate().execute();
    const [person] = await operatorPay(tx, id);
    if (!person) throw notFound('operator');
    if (paise(rupees) > person.left_paise)
      throw invalid({
        rupees: person.left_paise
          ? `Only ${inRupees(person.left_paise)} is left to pay`
          : 'Nothing is left to pay',
      });
    await tx
      .insertInto('operator_payouts')
      .values({ operator_id: id, amount_paise: paise(rupees), paid_on: today() })
      .execute();
    await logActivity(tx, owner.id, 'Paid operator', 'staff', id, inRupees(paise(rupees)));
  });

/** Jobs already finished keep the pay they were done for. */
export const setOperatorRate = (owner: CurrentUser, id: number, rupees: number) =>
  db.transaction().execute(async (tx) => {
    const person = await tx
      .updateTable('users')
      .set({ pay_per_hour_paise: paise(rupees) })
      .where('id', '=', id)
      .where('role', '=', 'OPERATOR')
      .returning('id')
      .executeTakeFirst();
    if (!person) throw notFound('operator');
    await logActivity(tx, owner.id, 'Changed pay', 'staff', id, inRupees(paise(rupees)));
  });

/** Every loan with its next EMI. Overdue ones come first. */
export async function loans() {
  const rows = await db
    .selectFrom('loans as l')
    .innerJoin('machines as m', 'm.id', 'l.machine_id')
    .select(['l.id', 'l.lender', 'l.emi_paise', 'm.code', 'm.name'])
    .select((eb) =>
      jsonArrayFrom(
        eb
          .selectFrom('loan_instalments as i')
          .select(['i.due_on', 'i.paid_on'])
          .whereRef('i.loan_id', '=', 'l.id')
          .orderBy('i.due_on'),
      ).as('instalments'),
    )
    .execute();
  return rows
    .map(({ instalments, ...loan }) => {
      const open = instalments.filter((one) => !one.paid_on);
      const overdue = open.filter((one) => one.due_on < today()).length;
      return {
        ...loan,
        paid: instalments.length - open.length,
        total: instalments.length,
        next_due_on: open[0]?.due_on ?? null,
        overdue,
        overdue_paise: overdue * loan.emi_paise,
      };
    })
    .sort((a, b) => (a.next_due_on ?? '9999').localeCompare(b.next_due_on ?? '9999'));
}

export const addLoan = (owner: CurrentUser, input: z.output<typeof loanInput>) =>
  db.transaction().execute(async (tx) => {
    const loan = await tx
      .insertInto('loans')
      .values({
        machine_id: input.machineId,
        lender: input.lender,
        emi_paise: paise(input.rupees),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('loan_instalments')
      .values(
        Array.from({ length: input.months }, (_, i) => ({
          loan_id: loan.id,
          due_on: addMonths(input.firstDue, i),
        })),
      )
      .execute();
    await logActivity(tx, owner.id, 'Added loan', 'machine', input.machineId, input.lender);
    return loan;
  });

/** Names the EMI, so pressing twice cannot mark two of them. */
export const emiPaid = (owner: CurrentUser, loanId: number, dueOn: string) =>
  db.transaction().execute(async (tx) => {
    const done = await tx
      .updateTable('loan_instalments')
      .set({ paid_on: today() })
      .where('loan_id', '=', loanId)
      .where('due_on', '=', dueOn)
      .where('paid_on', 'is', null)
      .returning('due_on')
      .executeTakeFirst();
    if (!done) throw new AppError(409, 'This EMI is already marked as paid.');
    await logActivity(tx, owner.id, 'Paid EMI', 'loan', loanId, dueOn);
  });

const STAGES = Object.keys(CLAIM_STAGES) as ClaimStage[];
const after = (stage: ClaimStage) => STAGES[STAGES.indexOf(stage) + 1] ?? null;

export async function subsidyClaims() {
  const rows = await db
    .selectFrom('subsidy_claims as s')
    .innerJoin('machines as m', 'm.id', 's.machine_id')
    .select(['s.id', 's.machine_cost_paise', 's.percent', 's.applied_on', 's.received_on'])
    .select((eb) => ['m.code', 'm.name', eb.ref('s.stage').$castTo<ClaimStage>().as('stage')])
    .orderBy('s.id')
    .execute();
  return rows.map((row) => ({
    ...row,
    amount_paise: Math.round((row.machine_cost_paise * row.percent) / 100),
    next: after(row.stage),
  }));
}

export const addClaim = (owner: CurrentUser, input: z.output<typeof claimInput>) =>
  db.transaction().execute(async (tx) => {
    if (input.appliedOn > today()) throw invalid({ appliedOn: 'This day is still to come' });
    const claim = await tx
      .insertInto('subsidy_claims')
      .values({
        machine_id: input.machineId,
        machine_cost_paise: paise(input.rupees),
        percent: input.percent,
        applied_on: input.appliedOn,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await logActivity(tx, owner.id, 'Added subsidy claim', 'machine', input.machineId);
    return claim;
  });

/** One step at a time, in the order the office of the government does it. */
export const moveClaim = (owner: CurrentUser, id: number, stage: ClaimStage) =>
  db.transaction().execute(async (tx) => {
    const claim = await tx
      .selectFrom('subsidy_claims')
      .select((eb) => eb.ref('stage').$castTo<ClaimStage>().as('stage'))
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!claim) throw notFound('claim');
    if (after(claim.stage) !== stage)
      throw new AppError(409, `This claim is at "${CLAIM_STAGES[claim.stage]}" now.`);
    await tx
      .updateTable('subsidy_claims')
      .set({ stage, received_on: stage === 'RECEIVED' ? today() : null })
      .where('id', '=', id)
      .execute();
    await logActivity(tx, owner.id, 'Moved claim', 'claim', id, CLAIM_STAGES[stage]);
  });
