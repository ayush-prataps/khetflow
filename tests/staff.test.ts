import { beforeEach, describe, expect, test } from 'vitest';
import {
  addFarmer,
  inDays,
  logInAs,
  PASSWORD,
  PHONES,
  seedDrill,
  send,
  useApp,
  type Person,
} from './helpers.ts';

useApp();
let owner: Person;
beforeEach(async () => {
  owner = await logInAs('OWNER');
});

const asha = {
  name: 'Asha Verma',
  phone: '9000000050',
  role: 'MANAGER',
  password: 'only-for-asha',
};
const add = async (extra: object = {}) =>
  (await owner('POST', '/staff', { ...asha, ...extra })).body.id as number;
const canLogIn = async (phone: string, password: string) =>
  (await send('POST', '/login', { phone, password })).status;
const OPERATOR = 3;

describe('the owner manages staff', () => {
  test('nobody else can, and the list never holds the owner or a password', async () => {
    const manager = await logInAs('MANAGER');
    for (const [method, path] of [
      ['GET', '/staff'],
      ['POST', '/staff'],
      ['PUT', '/staff/3'],
      ['DELETE', '/staff/3'],
      ['POST', '/staff/3/bring-back'],
    ] as const)
      expect([method, path, (await manager(method, path)).status]).toEqual([method, path, 403]);

    const { body } = await owner('GET', '/staff');
    expect(body.map((one: { role: string }) => one.role)).not.toContain('OWNER');
    expect(Object.keys(body[0])).toEqual(['id', 'name', 'phone', 'role', 'active']);
    // The owner's own account cannot be changed or removed here.
    expect((await owner('DELETE', '/staff/1')).status).toBe(404);
    expect((await owner('PUT', '/staff/1', asha)).status).toBe(404);
  });
  test('a new person can log in at once and gets the screens of their role', async () => {
    await add();
    const login = await send('POST', '/login', { phone: asha.phone, password: asha.password });
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    expect((await send('GET', '/today', undefined, { cookie })).status).toBe(200);
    expect((await send('GET', '/staff', undefined, { cookie })).status).toBe(403);
  });
  test('refuses a short password, a second owner and a number already in use', async () => {
    const fields = async (extra: object) =>
      Object.keys((await owner('POST', '/staff', { ...asha, ...extra })).body.fields);
    expect(await fields({ password: 'short' })).toEqual(['password']);
    expect(await fields({ role: 'OWNER' })).toEqual(['role']);
    expect((await owner('POST', '/staff', { ...asha, phone: PHONES.MANAGER })).status).toBe(409);
  });
  test('a new password works at once, even after a lock-out, and ends the old login', async () => {
    const manager = await logInAs('MANAGER');
    for (let i = 0; i < 5; i++) await canLogIn(PHONES.MANAGER, 'forgotten');
    expect(await canLogIn(PHONES.MANAGER, PASSWORD)).toBe(429);

    const details = { name: 'Test MANAGER', phone: PHONES.MANAGER, role: 'MANAGER' };
    await owner('PUT', '/staff/2', { ...details, password: '' });
    expect((await manager('GET', '/today')).status).toBe(200);
    await owner('PUT', '/staff/2', { ...details, password: 'a-brand-new-one' });
    expect((await manager('GET', '/today')).status).toBe(401);
    expect(await canLogIn(PHONES.MANAGER, 'a-brand-new-one')).toBe(200);
    expect(await canLogIn(PHONES.MANAGER, PASSWORD)).toBe(401);
  });
  test('a removed person is logged out and kept, and can be brought back', async () => {
    const id = await add();
    expect(await canLogIn(asha.phone, asha.password)).toBe(200);
    await owner('DELETE', `/staff/${id}`);
    expect(await canLogIn(asha.phone, asha.password)).toBe(401);
    const { body } = await owner('GET', '/staff');
    expect(body.find((one: { id: number }) => one.id === id).active).toBe(false);
    await owner('POST', `/staff/${id}/bring-back`);
    expect(await canLogIn(asha.phone, asha.password)).toBe(200);
  });
  test('an operator with jobs to do stays until the work goes to someone else', async () => {
    await owner('POST', '/bookings', seedDrill(await addFarmer(owner, 'Ramesh', '7000200001')));
    const save = async (change: Record<string, string>) => {
      const { body } = await owner('GET', `/plan/preview?${new URLSearchParams(change)}`);
      return owner('POST', '/plan', { change, version: body.version });
    };
    await save({ kind: 'QUEUE' });
    const details = { name: 'Test OPERATOR', phone: PHONES.OPERATOR, role: 'MANAGER' };
    expect((await owner('DELETE', `/staff/${OPERATOR}`)).body.code).toBe('JOBS_LEFT');
    expect((await owner('PUT', `/staff/${OPERATOR}`, details)).body.code).toBe('JOBS_LEFT');

    await add({ role: 'OPERATOR' });
    const away = { operatorId: String(OPERATOR), from: inDays(1), to: inDays(3) };
    expect((await save({ kind: 'LEAVE', ...away })).status).toBe(200);
    expect((await owner('DELETE', `/staff/${OPERATOR}`)).status).toBe(200);
    const { operators } = (await owner('GET', `/plan?day=${inDays(1)}`)).body;
    expect(operators.map((one: { name: string }) => one.name)).toEqual(['Asha Verma']);
  });
});
