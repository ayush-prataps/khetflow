import { createHash, randomBytes, randomInt } from 'node:crypto';
import { sql } from 'kysely';
import type { Role } from '@shared/labels.ts';
import { db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import { hashPassword, passwordMatches } from './passwords.ts';

/** Staff and farmers are kept apart: a farmer's id is only ever used together with the role. */
export interface CurrentUser {
  id: number;
  name: string;
  role: Role;
}
/** For columns that say which member of staff did something. Empty when the farmer did it alone. */
export const staffId = (user: CurrentUser) => (user.role === 'FARMER' ? null : user.id);

export const SESSION_DAYS = 14;
const MAX_WRONG_PER_PHONE = 5;
const MAX_WRONG_PER_ADDRESS = 30;
/** A PIN has only 10,000 possibilities, so guessing is limited over a whole day too. */
const MAX_WRONG_PINS_PER_DAY = 10;
const isPin = (password: string) => /^\d{4}$/.test(password);

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
// Checked when the phone is unknown, so both cases take the same time.
const nobody = hashPassword(randomBytes(16).toString('hex'));

/**
 * One login for everyone. Four digits are a farmer's PIN, anything longer is a staff password.
 * Returns a new session token. The database keeps only its hash.
 */
export async function logIn(phone: string, password: string, address: string) {
  await stopTooManyAttempts(phone, address, isPin(password));
  const person = isPin(password)
    ? await findFarmer(phone, password)
    : await findStaff(phone, password);
  await db.insertInto('login_attempts').values({ phone, address, succeeded: !!person }).execute();
  if (!person) throw new AppError(401, 'That phone number and password or PIN do not match.');

  const token = randomBytes(32).toString('hex');
  await db
    .insertInto('sessions')
    .values({
      token_hash: hashToken(token),
      ...person,
      expires_at: sql`now() + ${SESSION_DAYS} * interval '1 day'`,
    })
    .execute();
  return token;
}

async function findStaff(phone: string, password: string) {
  const user = await db
    .selectFrom('users')
    .select(['id', 'password_hash'])
    .where('phone', '=', phone)
    .where('active', '=', true)
    .executeTakeFirst();
  const right = await passwordMatches(password, user?.password_hash ?? (await nobody));
  return right && user ? { user_id: user.id } : undefined;
}

/** A family may share one phone. Each farmer has an own PIN, so the PIN decides whose page opens. */
async function findFarmer(phone: string, pin: string) {
  const farmers = await db
    .selectFrom('farmers')
    .select(['id', 'pin_hash'])
    .where('phone', '=', phone)
    .where('pin_hash', 'is not', null)
    .execute();
  if (!farmers.length) await passwordMatches(pin, await nobody);
  for (const farmer of farmers)
    if (await passwordMatches(pin, farmer.pin_hash!)) return { farmer_id: farmer.id };
  return undefined;
}

/**
 * Gives a farmer a new PIN, chosen by chance. It is shown once to the person at the office, who
 * tells the farmer. After that only its hash is left.
 */
export async function newPin(staff: CurrentUser, farmerId: number) {
  const farmer = await db
    .selectFrom('farmers')
    .select('phone')
    .where('id', '=', farmerId)
    .executeTakeFirst();
  if (!farmer) throw notFound('farmer');
  let pin: string;
  do pin = String(randomInt(10_000)).padStart(4, '0');
  while (EASY_PINS.test(pin) || (await findFarmer(farmer.phone, pin)));
  const pin_hash = await hashPassword(pin);
  await db.transaction().execute(async (tx) => {
    await tx.updateTable('farmers').set({ pin_hash }).where('id', '=', farmerId).execute();
    await tx.deleteFrom('sessions').where('farmer_id', '=', farmerId).execute();
    await tx
      .deleteFrom('login_attempts')
      .where('phone', '=', farmer.phone)
      .where('succeeded', '=', false)
      .execute();
    await logActivity(tx, staff.id, 'Gave a new PIN', 'farmer', farmerId);
  });
  return { pin };
}
/** 0000 and 1234 are what anyone would try first. */
const EASY_PINS = /^(\d)\1{3}$|^1234$|^4321$/;

/** A correct login clears the earlier slips for that phone. The limit per address still counts them all. */
async function stopTooManyAttempts(phone: string, address: string, pin: boolean) {
  const lately = sql<boolean>`at > now() - interval '15 minutes'`;
  const sinceRight = sql<boolean>`phone = ${phone} AND at > coalesce(
    (SELECT max(at) FROM login_attempts WHERE phone = ${phone} AND succeeded), '-infinity')`;
  const wrong = await db
    .selectFrom('login_attempts')
    .select((eb) => [
      eb.fn.countAll<number>().filterWhere(sinceRight).filterWhere(lately).as('phone'),
      eb.fn.countAll<number>().filterWhere(sinceRight).as('phoneToday'),
      eb.fn
        .countAll<number>()
        .filterWhere('address', '=', address)
        .filterWhere(lately)
        .as('address'),
    ])
    .where('succeeded', '=', false)
    .where('at', '>', sql<Date>`now() - interval '1 day'`)
    .executeTakeFirstOrThrow();
  if (pin && wrong.phoneToday >= MAX_WRONG_PINS_PER_DAY)
    throw new AppError(429, 'Too many wrong PINs today. Please call the office for a new one.');
  if (wrong.phone >= MAX_WRONG_PER_PHONE || wrong.address >= MAX_WRONG_PER_ADDRESS) {
    throw new AppError(429, 'Too many wrong tries. Please wait 15 minutes and try again.');
  }
}

export async function userForToken(token: string): Promise<CurrentUser | undefined> {
  const person = await db
    .selectFrom('sessions as s')
    .leftJoin('users as u', (join) =>
      join.onRef('u.id', '=', 's.user_id').on('u.active', '=', true),
    )
    .leftJoin('farmers as f', 'f.id', 's.farmer_id')
    .select([
      'u.id as user_id',
      'u.name as staff',
      'u.role',
      'f.id as farmer_id',
      'f.name as farmer',
    ])
    .where('s.token_hash', '=', hashToken(token))
    .where('s.expires_at', '>', sql<Date>`now()`)
    .executeTakeFirst();
  if (person?.user_id)
    return { id: person.user_id, name: person.staff!, role: person.role as Role };
  if (person?.farmer_id) return { id: person.farmer_id, name: person.farmer!, role: 'FARMER' };
  return undefined;
}

export const logOut = (token: string) =>
  db.deleteFrom('sessions').where('token_hash', '=', hashToken(token)).execute();
