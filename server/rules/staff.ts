import { sql } from 'kysely';
import { count, day } from '@shared/format.ts';
import type { z } from 'zod';
import type { changeStaffInput, newStaffInput } from '@shared/schemas.ts';
import { db, type Db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';
import { hashPassword } from './passwords.ts';
import { lockCalendar } from './calendar.ts';

/** Everyone the owner manages, with those who were removed. Never sends the password hash. */
export const listStaff = () =>
  db
    .selectFrom('users')
    .select(['id', 'name', 'phone', 'role', 'active'])
    .where('role', '<>', 'OWNER')
    .orderBy('name')
    .execute();

export async function addStaff(owner: CurrentUser, input: z.output<typeof newStaffInput>) {
  const { password, ...person } = input;
  const password_hash = await hashPassword(password);
  return db.transaction().execute(async (tx) => {
    const added = await tx
      .insertInto('users')
      .values({ ...person, password_hash })
      .returning('id')
      .executeTakeFirstOrThrow();
    await logActivity(tx, owner.id, 'Added staff', 'staff', added.id, person.role);
    return added;
  });
}

/** An empty password keeps the old one. A new one ends every login made with the old one. */
export async function changeStaff(
  owner: CurrentUser,
  id: number,
  input: z.output<typeof changeStaffInput>,
) {
  const { password, ...person } = input;
  const password_hash = password ? await hashPassword(password) : undefined;
  await db.transaction().execute(async (tx) => {
    const before = await lockPerson(tx, id);
    if (before.role === 'OPERATOR' && person.role !== 'OPERATOR') await stopIfJobsLeft(tx, before);
    await tx
      .updateTable('users')
      .set({ ...person, password_hash })
      .where('id', '=', id)
      .execute();
    if (password) {
      await tx.deleteFrom('sessions').where('user_id', '=', id).execute();
      // Someone who forgot their password has often locked themselves out by trying.
      await tx
        .deleteFrom('login_attempts')
        .where('phone', '=', person.phone)
        .where('succeeded', '=', false)
        .execute();
    }
    const note = password ? `${person.role}, new password` : person.role;
    await logActivity(tx, owner.id, 'Changed staff', 'staff', id, note);
  });
}

/** Removed staff cannot log in or be given jobs. They stay saved, because past jobs name them. */
export async function setStaffActive(owner: CurrentUser, id: number, active: boolean) {
  await db.transaction().execute(async (tx) => {
    const person = await lockPerson(tx, id);
    if (!active) {
      await stopIfJobsLeft(tx, person);
      await tx.deleteFrom('sessions').where('user_id', '=', id).execute();
    }
    await tx.updateTable('users').set({ active }).where('id', '=', id).execute();
    await logActivity(tx, owner.id, active ? 'Brought back staff' : 'Removed staff', 'staff', id);
  });
}

/** Holds the calendar too, so nobody gets a job while they are being removed. */
async function lockPerson(tx: Db, id: number) {
  await lockCalendar(tx);
  const person = await tx
    .selectFrom('users')
    .select(['id', 'name', 'role'])
    .where('id', '=', id)
    .where('role', '<>', 'OWNER')
    .forUpdate()
    .executeTakeFirst();
  if (!person) throw notFound('staff member');
  return person;
}

async function stopIfJobsLeft(tx: Db, person: { id: number; name: string }) {
  const { jobs, last } = await tx
    .selectFrom('calendar_blocks as c')
    .innerJoin('jobs as j', 'j.id', 'c.job_id')
    .select((eb) => [eb.fn.countAll<number>().as('jobs'), eb.fn.max('c.starts_at').as('last')])
    .where('c.operator_id', '=', person.id)
    .where((eb) =>
      eb.or([
        eb('j.status', '=', 'STARTED'),
        eb('j.status', '=', 'PLANNED').and('c.ends_at', '>', sql<Date>`app_now()`),
      ]),
    )
    .executeTakeFirstOrThrow();
  if (jobs)
    throw new AppError(
      409,
      `${person.name} still has ${count(jobs, 'job')} to do, up to ${day(last)}. On the Calendar page, press "Operator away" for those days first, so the work goes to someone else.`,
      { code: 'JOBS_LEFT' },
    );
}
