import { beforeEach, describe, expect, test } from 'vitest';
import { db } from '../server/db.ts';
import { addFarmer, inDays, logInAs, RENTAL, seedDrill, useApp, type Person } from './helpers.ts';

useApp();
let manager: Person;
beforeEach(async () => {
  manager = await logInAs('MANAGER');
});

const rows = async (table: 'bookings' | 'requests' | 'messages') =>
  (await db.selectFrom(table).select('id').execute()).length;
const ringAt = (phone: string, minutesAgo: number) =>
  db
    .insertInto('requests')
    .values({
      source: 'MISSED_CALL',
      phone,
      received_at: new Date(Date.now() - minutesAgo * 60_000),
    })
    .returning('id')
    .executeTakeFirstOrThrow();

describe('one booking', () => {
  test('saves the acres, the price of that day and the Hindi message together', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const { status, body } = await manager('POST', '/bookings', seedDrill(ramesh));
    expect(status).toBe(201);
    expect(body.turn).toBe(1);
    const saved = await db.selectFrom('bookings').selectAll().executeTakeFirstOrThrow();
    expect(saved).toMatchObject({
      acres: 3.31,
      unit: 'ACRE',
      rate_paise: 90_000,
      status: 'WAITING',
    });

    const [message] = (await manager('GET', '/messages')).body.rows;
    expect(message).toMatchObject({ to_phone: '7000200001', status: 'SENT', body: body.message });
    for (const part of [String(body.token), 'सीड ड्रिल', 'सड़क वाला खेत', '3.31 एकड़', 'सांवेर']) {
      expect(message.body).toContain(part);
    }
  });
  test('a later price change does not touch bookings already made', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    await manager('POST', '/bookings', seedDrill(ramesh));
    await db
      .updateTable('rental_types')
      .set({ rate_paise: 100_000 })
      .where('id', '=', RENTAL.SEED_DRILL)
      .execute();
    expect((await manager('GET', '/bookings')).body.rows[0].rate_paise).toBe(90_000);
  });
  test('refuses missing or impossible details and saves nothing', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const suresh = await addFarmer(manager, 'Suresh Jat', '7000200002');
    const wrong: [object, number][] = [
      [{ crop: null }, 400],
      [{ fieldId: null }, 400],
      [{ fieldId: suresh.fieldId }, 400],
      [{ farmerId: 999 }, 404],
      [{ rentalTypeId: 999 }, 404],
      [{ wantedFrom: inDays(-1) }, 400],
      [{ wantedTo: inDays(0) }, 400],
      [{ wantedTo: inDays(900) }, 400],
      [{ wantedFrom: '2026-02-31' }, 400],
      [{ requestId: 999 }, 409],
    ];
    for (const [change, status] of wrong) {
      expect([
        change,
        (await manager('POST', '/bookings', seedDrill(ramesh, change))).status,
      ]).toEqual([change, status]);
    }
    expect([await rows('bookings'), await rows('requests'), await rows('messages')]).toEqual([
      0, 0, 0,
    ]);
  });
  test('a tool needs no field or crop', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const pump = {
      farmerId: ramesh.farmerId,
      rentalTypeId: RENTAL.WATER_PUMP,
      wantedFrom: inDays(0),
      wantedTo: inDays(2),
    };
    expect((await manager('POST', '/bookings', pump)).status).toBe(201);
    expect(
      await db.selectFrom('bookings').select(['field_id', 'crop', 'acres']).executeTakeFirst(),
    ).toEqual({
      field_id: null,
      crop: null,
      acres: null,
    });
  });
  test('two staff booking the same field at the same moment make one booking', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => manager('POST', '/bookings', seedDrill(ramesh))),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, ...Array(7).fill(409)]);
    expect(await rows('bookings')).toBe(1);
  });
});

describe('the queue', () => {
  test('goes by when they first asked, not by when staff typed it in', async () => {
    const early = await addFarmer(manager, 'Early Caller', '7000200001');
    const late = await addFarmer(manager, 'Late Caller', '7000200002');
    const walkIn = await addFarmer(manager, 'Walk In', '7000200003');
    const first = await ringAt('7000200001', 90);
    const second = await ringAt('7000200002', 30);

    expect((await manager('POST', '/bookings', seedDrill(walkIn))).body.turn).toBe(1);
    expect(
      (await manager('POST', '/bookings', seedDrill(late, { requestId: second.id }))).body.turn,
    ).toBe(1);
    expect(
      (await manager('POST', '/bookings', seedDrill(early, { requestId: first.id }))).body.turn,
    ).toBe(1);

    const queue = (await manager('GET', '/bookings')).body.rows;
    expect(queue.map((b: { turn: number; farmer: string }) => [b.turn, b.farmer])).toEqual([
      [1, 'Early Caller'],
      [2, 'Late Caller'],
      [3, 'Walk In'],
    ]);
  });
  test('each kind of machine has its own queue, and a cancelled booking frees its place', async () => {
    const one = await addFarmer(manager, 'One', '7000200001');
    const two = await addFarmer(manager, 'Two', '7000200002');
    const first = (await manager('POST', '/bookings', seedDrill(one))).body;
    expect((await manager('POST', '/bookings', seedDrill(two))).body.turn).toBe(2);
    expect(
      (await manager('POST', '/bookings', seedDrill(one, { rentalTypeId: RENTAL.HARVESTER }))).body
        .turn,
    ).toBe(1);

    expect((await manager('POST', `/bookings/${first.id}/cancel`, { reason: '  ' })).status).toBe(
      400,
    );
    expect(
      (await manager('POST', `/bookings/${first.id}/cancel`, { reason: 'Farmer asked' })).status,
    ).toBe(200);
    expect(
      (await manager('POST', `/bookings/${first.id}/cancel`, { reason: 'Again' })).status,
    ).toBe(409);
    const queue = (await manager('GET', `/bookings?rentalTypeId=${RENTAL.SEED_DRILL}`)).body.rows;
    expect(queue.map((b: { turn: number; farmer: string }) => [b.turn, b.farmer])).toEqual([
      [1, 'Two'],
    ]);
    expect((await manager('GET', `/farmers/${one.farmerId}`)).body.messages[0].body).toContain(
      'रद्द',
    );
  });
});

describe('a sarpanch booking for twenty families', () => {
  const families = (total: number) =>
    Promise.all(
      Array.from({ length: total }, (_, i) =>
        addFarmer(manager, `Family ${i + 1}`, String(7000300001 + i)),
      ),
    );
  const order = (list: { farmerId: number; fieldId: number }[]) => ({
    callerPhone: '7000300001',
    rentalTypeId: RENTAL.HARVESTER,
    crop: 'WHEAT',
    wantedFrom: inDays(80),
    wantedTo: inDays(90),
    families: list,
  });

  test('gives twenty places behind everyone who asked earlier, and twenty-one messages', async () => {
    const earlier = await addFarmer(manager, 'Asked Earlier', '7000200001');
    await manager('POST', '/bookings', seedDrill(earlier, { rentalTypeId: RENTAL.HARVESTER }));
    const { status, body } = await manager('POST', '/bookings/group', order(await families(20)));
    expect(status).toBe(201);
    expect(body.map((b: { turn: number }) => b.turn)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 2),
    );
    expect(new Set(body.map((b: { token: number }) => b.token)).size).toBe(20);
    expect(await rows('messages')).toBe(1 + 21);
  });
  test('books all of them or none of them', async () => {
    const list = await families(4);
    const call = await ringAt('7000300001', 10);
    list[3] = { ...list[3]!, fieldId: list[0]!.fieldId };
    expect(
      (await manager('POST', '/bookings/group', { ...order(list), requestId: call.id })).status,
    ).toBe(400);
    expect([await rows('bookings'), await rows('messages')]).toEqual([0, 0]);
    expect((await manager('GET', `/requests/${call.id}`)).body.status).toBe('NEW');
  });
  test('refuses the same field twice in one list', async () => {
    const [one] = await families(1);
    expect((await manager('POST', '/bookings/group', order([one!, one!]))).status).toBe(409);
    expect(await rows('bookings')).toBe(0);
  });
});

describe('requests', () => {
  const missedCall = { source: 'MISSED_CALL', phone: '7000200009' };

  test('ringing ten times at once is one request, one message and the first time kept', async () => {
    await Promise.all(Array.from({ length: 10 }, () => manager('POST', '/requests', missedCall)));
    const before = (await manager('GET', '/requests')).body;
    expect(before.total).toBe(1);
    expect(before.rows[0].times_called).toBe(10);
    expect(await rows('messages')).toBe(1);

    await manager('POST', '/requests', missedCall);
    const after = (await manager('GET', '/requests')).body.rows[0];
    expect(after).toMatchObject({ times_called: 11, received_at: before.rows[0].received_at });
  });
  test('only a phone number is needed', async () => {
    expect(
      (await manager('POST', '/requests', { source: 'CALL', phone: '70002 00009' })).status,
    ).toBe(201);
    expect(
      (await manager('POST', '/requests', { source: 'CALL', phone: '12345' })).body.fields,
    ).toHaveProperty('phone');
    expect(
      (await manager('POST', '/requests', { source: 'PIGEON', phone: '7000200009' })).status,
    ).toBe(400);
  });
  test('longest wait comes first', async () => {
    await ringAt('7000200001', 5);
    await ringAt('7000200002', 50);
    const list = (await manager('GET', '/requests')).body.rows;
    expect(list.map((request: { phone: string }) => request.phone)).toEqual([
      '7000200002',
      '7000200001',
    ]);
  });
  test('closing needs a reason, and can only happen once', async () => {
    const { id } = await ringAt('7000200001', 5);
    expect((await manager('POST', `/requests/${id}/close`, {})).status).toBe(400);
    const both = await Promise.all(
      [1, 2].map(() => manager('POST', `/requests/${id}/close`, { reason: 'Wrong number' })),
    );
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });
  test('two staff cannot turn one call into two bookings', async () => {
    const one = await addFarmer(manager, 'One', '7000200001');
    const two = await addFarmer(manager, 'Two', '7000200002');
    const { id } = await ringAt('7000200001', 5);
    const both = await Promise.all(
      [one, two].map((family) =>
        manager('POST', '/bookings', seedDrill(family, { requestId: id })),
      ),
    );
    expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(await rows('bookings')).toBe(1);
  });
});
