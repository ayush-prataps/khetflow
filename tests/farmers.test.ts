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
    expect((await manager('GET', `/farmers/${ramesh.farmerId}`)).body.bookings[0].acres).toBe(3.31);
  });
  test('the owner sets the bigha of a district. Saved fields keep their acres', async () => {
    const owner = await logInAs('OWNER');
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const indore = '/districts/1/bigha';
    expect((await manager('PUT', indore, { acresPerBigha: 0.3 })).status).toBe(403);
    for (const acresPerBigha of ['', 0, -1, 0.05, 3, 0.27551, 'big'])
      expect((await owner('PUT', indore, { acresPerBigha })).status).toBe(400);
    expect((await owner('PUT', '/districts/99/bigha', { acresPerBigha: 0.3 })).status).toBe(404);

    expect((await owner('PUT', indore, { acresPerBigha: '0.3' })).status).toBe(200);
    const suresh = await addFarmer(manager, 'Suresh Patidar', '7000200002');
    const acresOf = async (id: number) =>
      (await manager('GET', `/farmers/${id}`)).body.fields[0].area_acres;
    expect([await acresOf(ramesh.farmerId), await acresOf(suresh.farmerId)]).toEqual([3.31, 3.6]);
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

describe('farmer groups', () => {
  const farmer = async (i: number) =>
    (await addFarmer(manager, `Farmer ${i}`, `700020000${i}`)).farmerId;
  const samuh = (memberIds: number[], extra: object = {}) => ({
    name: 'Sanwer Kisan Samuh',
    villageId: SANWER,
    memberIds,
    headFarmerId: memberIds[0],
    ...extra,
  });
  const groups = async () => (await manager('GET', '/lookups')).body.groups;
  const members = async (id: number) =>
    (await manager('GET', `/families?groupId=${id}`)).body.map((one: { id: number }) => one.id);

  test('are added with their families, and the saved list is the whole list', async () => {
    const [one, two, three] = [await farmer(1), await farmer(2), await farmer(3)];
    const added = await manager('POST', '/groups', samuh([one, two]));
    expect(added.status).toBe(201);
    expect(await groups()).toMatchObject([
      { name: 'Sanwer Kisan Samuh', families: 2, head: 'Farmer 1', head_phone: '7000200001' },
    ]);
    const change = samuh([two, three], { name: 'New name' });
    expect((await manager('PUT', `/groups/${added.body.id}`, change)).status).toBe(200);
    expect(await members(added.body.id)).toEqual([two, three]);
    expect(await groups()).toMatchObject([{ name: 'New name', head: 'Farmer 2' }]);
  });
  test('need a name of their own, a family, and a head who is one of the families', async () => {
    const [one, two] = [await farmer(1), await farmer(2)];
    const refused = async (input: object) => (await manager('POST', '/groups', input)).body;
    expect(Object.keys((await refused(samuh([]))).fields)).toContain('memberIds');
    expect(Object.keys((await refused(samuh([one], { name: ' ' }))).fields)).toEqual(['name']);
    const outsider = await refused(samuh([one], { headFarmerId: two }));
    expect(Object.keys(outsider.fields)).toEqual(['headFarmerId']);
    expect((await manager('POST', '/groups', samuh([one, 999]))).status).toBe(404);
    expect(await groups()).toEqual([]);

    await manager('POST', '/groups', samuh([one]));
    expect((await manager('POST', '/groups', samuh([two]))).status).toBe(409);
    expect((await manager('PUT', '/groups/999', samuh([two], { name: 'Other' }))).status).toBe(404);
  });
  test('never lose their head by accident', async () => {
    const [one, two] = [await farmer(1), await farmer(2)];
    const { id } = (await manager('POST', '/groups', samuh([one, two]))).body;
    const other = samuh([one], { name: 'Other Samuh' });
    expect((await manager('POST', '/groups', other)).status).toBe(409);
    const details = { name: 'Farmer 1', phone: '7000200001', villageId: SANWER, groupId: null };
    expect((await manager('PUT', `/farmers/${one}`, details)).status).toBe(409);
    expect(await members(id)).toEqual([one, two]);
  });
  test('are deleted by the owner only. Families stay, and bookings keep the agreed rate', async () => {
    const owner = await logInAs('OWNER');
    const family = await addFarmer(manager, 'Member', '7000200001');
    const { id } = (await manager('POST', '/groups', samuh([family.farmerId]))).body;
    const agreed = { groupId: id, rentalTypeId: RENTAL.SEED_DRILL, rupees: 850 };
    await owner('PUT', '/group-rates', agreed);
    await manager('POST', '/bookings', seedDrill(family));

    expect((await manager('DELETE', `/groups/${id}`)).status).toBe(403);
    expect((await owner('DELETE', `/groups/${id}`)).status).toBe(200);
    expect(await groups()).toEqual([]);
    expect((await manager('GET', `/farmers/${family.farmerId}`)).body.group).toBeNull();
    expect(await db.selectFrom('bookings').select('rate_paise').execute()).toEqual([
      { rate_paise: 85_000 },
    ]);
    expect((await owner('DELETE', `/groups/${id}`)).status).toBe(404);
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
