import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { addFleetAndRentals } from '../db/seed/index.ts';
import type { Role } from '../shared/labels.ts';
import { createApp } from '../server/app.ts';
import { today } from '../server/clock.ts';
import { atHour } from '../shared/days.ts';
import { db } from '../server/db.ts';
import { hashPassword } from '../server/rules/passwords.ts';

export const PASSWORD = 'only-for-tests';
export const PHONES: Record<Role, string> = {
  OWNER: '9000000001',
  MANAGER: '9000000002',
  OPERATOR: '9000000003',
  MECHANIC: '9000000004',
  FARMER: '9000000005',
};
export const PIN = '2580';

let address = '';
let server: Server;
const hashes = Promise.all([hashPassword(PASSWORD), hashPassword(PIN)]);

/** Runs the real app on a free port, with the same small set of people and land before each test. */
export function useApp() {
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((ready) => server.once('listening', ready));
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(resetData);
  afterAll(async () => {
    await new Promise((closed) => server.close(closed));
    await db.destroy();
  });
}

async function resetData() {
  await sql`TRUNCATE users, login_attempts, districts, machines, rental_types, files, requests, activity_log,
    spare_parts RESTART IDENTITY CASCADE`.execute(db);
  const [password_hash] = await hashes;
  await db
    .insertInto('users')
    .values(
      (Object.keys(PHONES) as Role[])
        .filter((role) => role !== 'FARMER')
        .map((role) => ({ name: `Test ${role}`, phone: PHONES[role], role, password_hash })),
    )
    .execute();
  await addFleetAndRentals();
  await db
    .insertInto('districts')
    .values([
      { name: 'Indore', acres_per_bigha: 0.2755 },
      { name: 'Dewas', acres_per_bigha: 0.3444 },
    ])
    .execute();
  await db
    .insertInto('villages')
    .values([
      { district_id: 1, name: 'Sanwer', lat: 22.974, lng: 75.827 },
      { district_id: 2, name: 'Barotha', lat: 22.892, lng: 76.176 },
    ])
    .execute();
}

export const SANWER = 1;
export const BAROTHA = 2;
export const RENTAL = {
  ROTAVATOR: 1,
  SEED_DRILL: 2,
  HARVESTER: 3,
  STRAW_REAPER: 4,
  SPRAYER: 5,
  WATER_PUMP: 6,
};

/** A day counted from today, as 'YYYY-MM-DD'. */
export const inDays = (days: number) =>
  new Date(Date.parse(today()) + days * 86_400_000).toISOString().slice(0, 10);

interface Answer {
  status: number;
  // Answers differ by address, and each test states what it expects.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

export async function send(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer> {
  const raw = body instanceof Uint8Array;
  const response = await fetch(`${address}/api${path}`, {
    method,
    headers: { ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw
      ? new Blob([body as Uint8Array<ArrayBuffer>])
      : body === undefined
        ? undefined
        : JSON.stringify(body),
  });
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('json');
  return {
    status: response.status,
    body: isJson ? JSON.parse(text) : text,
    headers: response.headers,
  };
}

/** Logs in and returns a sender that acts as that person. */
export const logInAs = (role: Exclude<Role, 'FARMER'>) => logInWith(PHONES[role], PASSWORD);

/** A farmer who has a PIN and a field, logged in on their own phone. */
export async function logInAsFarmer(as: Person, name = 'Test FARMER', phone = PHONES.FARMER) {
  const family = await addFarmer(as, name, phone);
  const [, pin_hash] = await hashes;
  await db.updateTable('farmers').set({ pin_hash }).where('id', '=', family.farmerId).execute();
  return { ...family, farmer: await logInWith(phone, PIN) };
}

export async function logInWith(phone: string, password: string) {
  const login = await send('POST', '/login', { phone, password });
  if (login.status !== 200) throw new Error(`Could not log in: ${login.body.message}`);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  return (method: string, path: string, body?: unknown) => send(method, path, body, { cookie });
}
export type Person = Awaited<ReturnType<typeof logInAs>>;

export async function addFarmer(as: Person, name: string, phone: string, bigha = 12) {
  const { body } = await as('POST', '/farmers', {
    name,
    phone,
    villageId: SANWER,
    field: { name: 'Roadside field', size: bigha, unit: 'BIGHA' },
  });
  const farmer = await as('GET', `/farmers/${body.id}`);
  return { farmerId: body.id as number, fieldId: farmer.body.fields[0].id as number };
}

export const seedDrill = (family: { farmerId: number; fieldId: number }, extra: object = {}) => ({
  ...family,
  rentalTypeId: RENTAL.SEED_DRILL,
  crop: 'WHEAT',
  day: inDays(1),
  ...extra,
});

/** Takes the time of a booking out again, for tests that write their own into the calendar. */
export async function dropTime(bookingId: number) {
  await sql`DELETE FROM calendar_blocks USING jobs j
    WHERE j.id = job_id AND j.booking_id = ${bookingId}`.execute(db);
  await db.deleteFrom('jobs').where('booking_id', '=', bookingId).execute();
}

export const TRACTOR = 1;
export const DRILL = 9;
export const OPERATOR = 3;
export const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(60)]);
export const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(60)]);
let phones = 0;
/** A booked job with a time, held by a tractor, a drill when needed, and the operator. */
export async function addJob(
  manager: Person,
  {
    rental = RENTAL.ROTAVATOR,
    day = today(),
    from = 6,
    to = 8,
    operatorId = OPERATOR,
    machine = TRACTOR,
    farmer = undefined as { farmerId: number; fieldId: number } | undefined,
  } = {},
) {
  const family =
    farmer ?? (await addFarmer(manager, 'Ramesh Patidar', `70002${10_000 + ++phones}`));
  const booked = await manager('POST', '/bookings', seedDrill(family, { rentalTypeId: rental }));
  // Tests need exact times, also in the past, so the time from booking is replaced.
  await dropTime(booked.body.id);
  const time = { from: atHour(day, from), to: atHour(day, to) };
  const { id } = await db
    .insertInto('jobs')
    .values({ booking_id: booked.body.id, planned_start: time.from, planned_end: time.to })
    .returning('id')
    .executeTakeFirstOrThrow();
  const held = { reason: 'JOB', job_id: id, starts_at: time.from, ends_at: time.to };
  await db
    .insertInto('calendar_blocks')
    .values([
      { ...held, machine_id: machine },
      ...(rental === RENTAL.SEED_DRILL ? [{ ...held, machine_id: DRILL }] : []),
      { ...held, operator_id: operatorId },
    ])
    .execute();
  return { ...family, id, bookingId: booked.body.id as number };
}
