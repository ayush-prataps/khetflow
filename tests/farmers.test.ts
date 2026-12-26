import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { db } from '../server/db.ts';
import {
  addFarmer,
  BAROTHA,
  logInAs,
  RENTAL,
  SANWER,
  seedDrill,
  useApp,
  type Person,
} from './helpers.ts';

useApp();
let manager: Person;
beforeEach(async () => {
  manager = await logInAs('MANAGER');
});

describe('fields', () => {
  test('the size is worked out by the server, using the bigha of the village', async () => {
    const { farmerId } = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const field = {
      name: 'Big field',
      size: 12,
      unit: 'BIGHA',
      villageId: BAROTHA,
      area_acres: 999,
    };
    expect((await manager('POST', `/farmers/${farmerId}/fields`, field)).body.area_acres).toBe(
      4.13,
    );
    const { fields } = (await manager('GET', `/farmers/${farmerId}`)).body;
    expect(fields[0]).toMatchObject({ area_acres: 3.31, said_value: 12, said_unit: 'BIGHA' });
  });
  test('correcting a size is recorded, and bookings already made keep theirs', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    await manager('POST', '/bookings', seedDrill(ramesh));
    const change = { name: 'Roadside field', size: 3, unit: 'ACRE', villageId: SANWER };
    expect((await manager('PUT', `/fields/${ramesh.fieldId}`, change)).status).toBe(200);
    const log = await db
      .selectFrom('activity_log')
      .selectAll()
      .where('action', '=', 'Changed field')
      .executeTakeFirst();
    expect(log).toMatchObject({ user_id: 2, note: '3.31 acres to 3 acres' });
    expect((await manager('GET', '/bookings')).body.rows[0].acres).toBe(3.31);
  });
  test.each([0, -3, 501, 3.333, 'abc', '', null])('refuses %s as a size', async (size) => {
    const { farmerId } = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const field = { name: 'Big field', size, unit: 'BIGHA', villageId: SANWER };
    const { status, body } = await manager('POST', `/farmers/${farmerId}/fields`, field);
    expect([status, Object.keys(body.fields)]).toEqual([400, ['size']]);
  });
});

describe('farmers', () => {
  test('a family sharing a phone is allowed after asking, the same person twice is not', async () => {
    await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const brother = { name: 'Suresh Patidar', phone: '7000200001', villageId: SANWER };
    const asked = await manager('POST', '/farmers', brother);
    expect([asked.status, asked.body.code]).toEqual([409, 'PHONE_IN_USE']);
    expect((await manager('POST', '/farmers', { ...brother, sharedPhone: true })).status).toBe(201);
    expect((await manager('POST', '/farmers', { ...brother, sharedPhone: true })).status).toBe(409);
    expect((await manager('GET', '/farmers/by-phone/7000200001')).body).toHaveLength(2);
  });
  test('the Hindi name is used in messages only, and never after the name is changed', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    await db.updateTable('farmers').set({ name_hi: 'रमेश पाटीदार' }).execute();
    const details = { name: 'Ramesh Patidar', phone: '7000200001', villageId: BAROTHA };
    const greeting = async (rentalTypeId: number) =>
      (await manager('POST', '/bookings', { ...seedDrill(ramesh), rentalTypeId })).body.message;

    expect((await manager('PUT', `/farmers/${ramesh.farmerId}`, details)).status).toBe(200);
    expect(await greeting(RENTAL.SEED_DRILL)).toContain('नमस्ते रमेश पाटीदार जी');
    const { messages: _sent, ...shown } = (await manager('GET', `/farmers/${ramesh.farmerId}`))
      .body;
    expect(JSON.stringify(shown)).not.toMatch(/[\u0900-\u097F]/);

    await manager('PUT', `/farmers/${ramesh.farmerId}`, { ...details, name: 'Suresh Patidar' });
    expect(await greeting(RENTAL.HARVESTER)).toContain('नमस्ते Suresh Patidar जी');
  });
  test('search treats every letter as plain text', async () => {
    await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const found = async (search: string) =>
      (await manager('GET', `/farmers?search=${encodeURIComponent(search)}`)).body.total;
    expect(await found('patid')).toBe(1);
    expect(await found('sanwer')).toBe(1);
    expect(await found('00001')).toBe(1);
    expect(await found('%')).toBe(0);
    expect(await found("' OR 1=1 --")).toBe(0);
  });
});

describe('voice notes', () => {
  test('are saved and played back with their real type', async () => {
    const audio = readFileSync('db/seed/voice-note.m4a');
    const { status, body } = await manager('POST', '/voice-notes', audio);
    expect(status).toBe(201);
    const file = await manager('GET', `/files/${body.id}`);
    expect(file.headers.get('content-type')).toBe('audio/mp4');
  });
  test('anything else is refused, whatever it calls itself', async () => {
    expect(
      (await manager('POST', '/voice-notes', Buffer.from('<script>alert(1)</script>'))).status,
    ).toBe(400);
    expect((await manager('POST', '/voice-notes', Buffer.alloc(6 * 1024 * 1024))).status).toBe(413);
    expect((await manager('POST', '/voice-notes')).status).toBe(400);
  });
});
