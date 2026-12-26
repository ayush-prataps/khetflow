import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import type { Role } from '@shared/labels.ts';
import { db } from '../db.ts';
import { AppError } from '../errors.ts';
import { hashPassword, passwordMatches } from './passwords.ts';

export interface CurrentUser {
  id: number;
  name: string;
  role: Role;
}

export const SESSION_DAYS = 14;
const MAX_WRONG_PER_PHONE = 5;
const MAX_WRONG_PER_ADDRESS = 30;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
// Checked when the phone is unknown, so both cases take the same time.
const nobody = hashPassword(randomBytes(16).toString('hex'));

/** Returns a new session token. The database keeps only its hash. */
export async function logIn(phone: string, password: string, address: string) {
  await stopTooManyAttempts(phone, address);
  const user = await db
    .selectFrom('users')
    .select(['id', 'password_hash'])
    .where('phone', '=', phone)
    .where('active', '=', true)
    .executeTakeFirst();
  const succeeded =
    (await passwordMatches(password, user?.password_hash ?? (await nobody))) && !!user;
  await db.insertInto('login_attempts').values({ phone, address, succeeded }).execute();
  if (!succeeded) throw new AppError(401, 'That phone number and password do not match.');

  const token = randomBytes(32).toString('hex');
  await db
    .insertInto('sessions')
    .values({
      token_hash: hashToken(token),
      user_id: user.id,
      expires_at: sql`now() + ${SESSION_DAYS} * interval '1 day'`,
    })
    .execute();
  return token;
}

/** A correct login clears the earlier slips for that phone. The limit per address still counts them all. */
async function stopTooManyAttempts(phone: string, address: string) {
  const wrong = await db
    .selectFrom('login_attempts')
    .select((eb) => [
      eb.fn
        .countAll<number>()
        .filterWhere('phone', '=', phone)
        .filterWhere(
          sql<boolean>`at > coalesce(
            (SELECT max(at) FROM login_attempts WHERE phone = ${phone} AND succeeded), '-infinity')`,
        )
        .as('phone'),
      eb.fn.countAll<number>().filterWhere('address', '=', address).as('address'),
    ])
    .where('succeeded', '=', false)
    .where('at', '>', sql<Date>`now() - interval '15 minutes'`)
    .executeTakeFirstOrThrow();
  if (wrong.phone >= MAX_WRONG_PER_PHONE || wrong.address >= MAX_WRONG_PER_ADDRESS) {
    throw new AppError(429, 'Too many wrong tries. Please wait 15 minutes and try again.');
  }
}

export async function userForToken(token: string): Promise<CurrentUser | undefined> {
  const user = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select(['users.id', 'users.name', 'users.role'])
    .where('token_hash', '=', hashToken(token))
    .where('expires_at', '>', sql<Date>`now()`)
    .where('users.active', '=', true)
    .executeTakeFirst();
  return user as CurrentUser | undefined;
}

export const logOut = (token: string) =>
  db.deleteFrom('sessions').where('token_hash', '=', hashToken(token)).execute();
