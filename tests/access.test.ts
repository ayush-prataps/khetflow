import { describe, expect, test } from 'vitest';
import { db } from '../server/db.ts';
import { api } from '../server/routes/index.ts';
import { logInAs, PASSWORD, PHONES, send, useApp } from './helpers.ts';

useApp();

const OPEN_TO_ALL = ['/login', '/logout', '/me', '/queue'];
// Read from the app itself, so a new address cannot be forgotten here.
const addresses = api.stack
  .flatMap(({ route }) =>
    route && !OPEN_TO_ALL.includes(route.path)
      ? route.stack.map((layer) => [layer.method.toUpperCase(), route.path] as const)
      : [],
  )
  .filter(([method, path], i, all) => all.findIndex(([m, p]) => m === method && p === path) === i)
  .map(
    ([method, path]) =>
      [method, path.replace(/:phone/, PHONES.OWNER).replace(/:\w+/g, '1')] as const,
  );
const isJobSheet = ([, path]: readonly [string, string]) => path.startsWith('/my/');
const officeAddresses = addresses.filter((one) => !isJobSheet(one));

describe('who can open what', () => {
  test('every address refuses people who are not logged in', async () => {
    expect(officeAddresses.length).toBeGreaterThan(20);
    for (const [method, path] of addresses) {
      expect([method, path, (await send(method, path)).status]).toEqual([method, path, 401]);
    }
  });
  test.each(['OPERATOR', 'MECHANIC'] as const)(
    'every office address refuses the %s',
    async (role) => {
      const person = await logInAs(role);
      for (const [method, path] of officeAddresses) {
        expect([method, path, (await person(method, path)).status]).toEqual([method, path, 403]);
      }
    },
  );
  test.each(['OWNER', 'MANAGER', 'MECHANIC'] as const)(
    'the job sheet refuses the %s',
    async (role) => {
      const person = await logInAs(role);
      const jobSheet = addresses.filter(isJobSheet);
      expect(jobSheet.length).toBeGreaterThan(5);
      for (const [method, path] of jobSheet) {
        expect([method, path, (await person(method, path)).status]).toEqual([method, path, 403]);
      }
    },
  );
  test('the owner and the manager can open the office pages', async () => {
    for (const role of ['OWNER', 'MANAGER'] as const) {
      const person = await logInAs(role);
      for (const path of [
        '/today',
        '/requests',
        '/bookings',
        '/farmers',
        '/messages',
        '/fleet',
        '/lookups',
        '/jobs/held',
        '/bills',
        '/diesel',
      ]) {
        expect((await person('GET', path)).status).toBe(200);
      }
    }
  });
});

describe('login', () => {
  test('remembers who logged in, and never sends the password hash', async () => {
    const manager = await logInAs('MANAGER');
    expect((await manager('GET', '/me')).body).toEqual({
      id: 2,
      name: 'Test MANAGER',
      role: 'MANAGER',
    });
    expect((await send('GET', '/me')).body).toBeNull();
  });
  test('the cookie is hidden from page scripts and still works on plain http', async () => {
    const login = await send('POST', '/login', { phone: PHONES.OWNER, password: PASSWORD });
    const cookie = login.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Secure');
  });
  test('neither the password nor the session is stored in a usable form', async () => {
    const login = await send('POST', '/login', { phone: PHONES.OWNER, password: PASSWORD });
    const token = login.headers.get('set-cookie')!.split(';')[0]!.split('=')[1]!;
    const session = await db.selectFrom('sessions').selectAll().executeTakeFirstOrThrow();
    const user = await db.selectFrom('users').selectAll().executeTakeFirstOrThrow();
    expect(session.token_hash).not.toBe(token);
    expect(user.password_hash).not.toContain(PASSWORD);
  });
  test('says the same thing for a wrong password and an unknown phone', async () => {
    const wrong = await send('POST', '/login', { phone: PHONES.OWNER, password: 'nope' });
    const unknown = await send('POST', '/login', { phone: '9999999999', password: 'nope' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body.message).toBe(unknown.body.message);
  });
  test('stops after five wrong tries, even with the right password', async () => {
    for (let i = 0; i < 5; i++)
      await send('POST', '/login', { phone: PHONES.OWNER, password: 'nope' });
    expect((await send('POST', '/login', { phone: PHONES.OWNER, password: PASSWORD })).status).toBe(
      429,
    );
    expect(
      (await send('POST', '/login', { phone: PHONES.MANAGER, password: PASSWORD })).status,
    ).toBe(200);
  });
  test('a correct login clears earlier slips, so an ordinary typing mistake later does not lock them out', async () => {
    const tryWith = async (password: string) =>
      (await send('POST', '/login', { phone: PHONES.OWNER, password })).status;
    for (let i = 0; i < 4; i++) expect(await tryWith('nope')).toBe(401);
    expect(await tryWith(PASSWORD)).toBe(200);
    for (let i = 0; i < 4; i++) expect(await tryWith('nope')).toBe(401);
    expect(await tryWith(PASSWORD)).toBe(200);
    for (let i = 0; i < 5; i++) expect(await tryWith('nope')).toBe(401);
    expect(await tryWith(PASSWORD)).toBe(429);
  });
  test('logging out ends the session on the server too', async () => {
    const manager = await logInAs('MANAGER');
    await manager('POST', '/logout');
    expect((await manager('GET', '/today')).status).toBe(401);
  });
  test('a person who has left can no longer use an old login', async () => {
    const manager = await logInAs('MANAGER');
    await db.updateTable('users').set({ active: false }).where('role', '=', 'MANAGER').execute();
    expect((await manager('GET', '/today')).status).toBe(401);
  });
});

test('changes sent from another website are refused', async () => {
  const body = { phone: PHONES.OWNER, password: PASSWORD };
  expect((await send('POST', '/login', body, { origin: 'http://evil.example' })).status).toBe(403);
  expect((await send('POST', '/login', body, { origin: 'null' })).status).toBe(403);
});
