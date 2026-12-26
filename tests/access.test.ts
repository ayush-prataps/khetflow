import { describe, expect, test } from 'vitest';
import { today } from '../server/clock.ts';
import { db } from '../server/db.ts';
import { api } from '../server/routes/index.ts';
import { logInAs, logInAsFarmer, PASSWORD, PHONES, PIN, send, useApp } from './helpers.ts';

useApp();

const OPEN_TO_ALL = ['/login', '/logout', '/me', '/free'];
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
/** Who may open an address. Everyone else, logged in or not, is refused. */
const allowed = (path: string) =>
  path.startsWith('/my/')
    ? ['OPERATOR']
    : path.startsWith('/farmer-page')
      ? ['FARMER']
      : path.startsWith('/upkeep')
        ? ['OWNER', 'MANAGER', 'MECHANIC']
        : path.startsWith('/business')
          ? ['OWNER']
          : ['OWNER', 'MANAGER'];

describe('who can open what', () => {
  test('every address refuses people who are not logged in', async () => {
    expect(addresses.length).toBeGreaterThan(75);
    for (const [method, path] of addresses) {
      expect([method, path, (await send(method, path)).status]).toEqual([method, path, 401]);
    }
  });
  test.each(['OWNER', 'MANAGER', 'OPERATOR', 'MECHANIC', 'FARMER'] as const)(
    'the %s is refused everything that belongs to others',
    async (role) => {
      const person =
        role === 'FARMER'
          ? (await logInAsFarmer(await logInAs('MANAGER'))).farmer
          : await logInAs(role);
      const others = addresses.filter(([, path]) => !allowed(path).includes(role));
      expect(others.length).toBeGreaterThan(8);
      for (const [method, path] of others) {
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
        `/calendar?day=${today()}`,
        '/tools',
        '/farmers',
        '/messages',
        '/operators',
        '/upkeep/machines',
        '/upkeep/parts',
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

describe('a farmer logs in with a phone number and a PIN', () => {
  const tryWith = async (password: string, phone = PHONES.FARMER) =>
    send('POST', '/login', { phone, password });

  test('the office gives the PIN once, and only its hash is kept', async () => {
    const manager = await logInAs('MANAGER');
    const { farmer, farmerId } = await logInAsFarmer(manager);
    const { pin } = (await manager('POST', `/farmers/${farmerId}/pin`)).body;
    expect(pin).toMatch(/^\d{4}$/);
    const saved = await db.selectFrom('farmers').selectAll().executeTakeFirstOrThrow();
    expect(saved.pin_hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64,}$/);
    // The old PIN and the phone that was logged in with it stop at once.
    expect((await farmer('GET', '/farmer-page')).status).toBe(401);
    if (pin !== PIN) expect((await tryWith(PIN)).status).toBe(401);
    expect((await tryWith(pin)).status).toBe(200);
  });
  test('nobody gets in without a PIN, and five wrong tries are the end for now', async () => {
    const manager = await logInAs('MANAGER');
    const { farmerId } = await logInAsFarmer(manager);
    await db.updateTable('farmers').set({ pin_hash: null }).execute();
    expect((await tryWith(PIN)).status).toBe(401);
    const { pin } = (await manager('POST', `/farmers/${farmerId}/pin`)).body;
    const wrong = pin === '1111' ? '2222' : '1111';
    for (let i = 0; i < 5; i++) expect((await tryWith(wrong)).status).toBe(401);
    expect((await tryWith(pin)).status).toBe(429);
  });
  test('two families on one phone each get their own page', async () => {
    const manager = await logInAs('MANAGER');
    const one = await logInAsFarmer(manager, 'First Family');
    const body = { name: 'Second Family', phone: PHONES.FARMER, villageId: 1, sharedPhone: true };
    const second = (await manager('POST', '/farmers', body)).body.id;
    const { pin } = (await manager('POST', `/farmers/${second}/pin`)).body;
    expect(pin).not.toBe(PIN);
    const cookie = (await tryWith(pin)).headers.get('set-cookie')!.split(';')[0]!;
    expect((await send('GET', '/farmer-page', undefined, { cookie })).body.name).toBe(
      'Second Family',
    );
    expect((await one.farmer('GET', '/farmer-page')).body.name).toBe('First Family');
  });
  test('a new phone number needs a new PIN', async () => {
    const manager = await logInAs('MANAGER');
    const { farmer, farmerId } = await logInAsFarmer(manager);
    const details = { name: 'Test FARMER', phone: '9000000055', villageId: 1, groupId: null };
    expect((await manager('PUT', `/farmers/${farmerId}`, details)).status).toBe(200);
    expect((await farmer('GET', '/farmer-page')).status).toBe(401);
    expect((await tryWith(PIN, '9000000055')).status).toBe(401);
  });
});

test('changes sent from another website are refused', async () => {
  const body = { phone: PHONES.OWNER, password: PASSWORD };
  expect((await send('POST', '/login', body, { origin: 'http://evil.example' })).status).toBe(403);
  expect((await send('POST', '/login', body, { origin: 'null' })).status).toBe(403);
});
