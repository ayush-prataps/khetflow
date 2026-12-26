import { beforeEach, describe, expect, test } from 'vitest';
import { atHour } from '../shared/days.ts';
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
    // The first free time of the day, promised in the same step.
    expect(body.time).toMatchObject({
      start: atHour(inDays(1), 6).toISOString(),
      machines: ['TR-1', 'SD-1'],
      operator: 'Test OPERATOR',
    });
    const saved = await db.selectFrom('bookings').selectAll().executeTakeFirstOrThrow();
    expect(saved).toMatchObject({
      acres: 3.31,
      unit: 'ACRE',
      rate_paise: 90_000,
      status: 'SCHEDULED',
    });

    const [message] = (await manager('GET', '/messages')).body.rows;
    expect(message).toMatchObject({ to_phone: '7000200001', status: 'SENT', body: body.message });
    for (const part of [
      'Ramesh Patidar',
      String(body.token),
      'सीड ड्रिल',
      'Roadside field',
      '3.31 एकड़',
      'Sanwer',
      'सुबह 6 बजे',
    ]) {
      expect(message.body).toContain(part);
    }
  });
  test('a call that is booked leaves the list and stands in the calendar, with nothing left to plan', async () => {
    const ramesh = await addFarmer(manager, 'Ramesh Patidar', '7000200001');
    const call = await ringAt('7000200001', 30);
    const { body } = await manager('POST', '/bookings', seedDrill(ramesh, { requestId: call.id }));

    expect((await manager('GET', '/requests?status=NEW')).body.rows).toEqual([]);
    const { machines } = (await manager('GET', `/calendar?day=${inDays(1)}`)).body;
    for (const code of body.time.machines) {
      const machine = machines.find((one: { code: string }) => one.code === code);
      expect(machine.blocks).toMatchObject([
        {
          reason: 'JOB',
          status: 'PLANNED',
          token_no: body.token,
          farmer: 'Ramesh Patidar',
          operator: body.time.operator,
          from: body.time.start,
        },
      ]);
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
    expect((await db.selectFrom('bookings').select('rate_paise').execute())[0]!.rate_paise).toBe(
      90_000,
    );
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
      [{ day: inDays(-1) }, 400],
      [{ day: inDays(900) }, 400],
      [{ day: '2026-02-31' }, 400],
      [{ start: 'at eight' }, 400],
      // Nobody works at night, whatever was sent.
      [{ start: atHour(inDays(1), 3).toISOString() }, 409],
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
      day: inDays(0),
      until: inDays(2),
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

describe('choosing a time', () => {
  const times = async (fieldId: number, from = inDays(0)) =>
    (
      await manager(
        'GET',
        `/times?rentalTypeId=${RENTAL.SEED_DRILL}&fieldId=${fieldId}&from=${from}`,
      )
    ).body as { day: string; free: { start: string } | null }[];

  test('shows the first free time on each of seven days, and books exactly that', async () => {
    const one = await addFarmer(manager, 'One', '7000200001');
    const two = await addFarmer(manager, 'Two', '7000200002');
    const days = await times(one.fieldId);
    expect(days.map((day) => day.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map(inDays));
    const { start } = days[3]!.free!;
    const booked = await manager('POST', '/bookings', seedDrill(one, { day: inDays(3), start }));
    expect(booked.body.time.start).toBe(start);
    // The same operator is needed, so the next farmer sees a later time on that day only.
    const after = await times(two.fieldId);
    expect(+new Date(after[3]!.free!.start)).toBeGreaterThan(+new Date(start));
    expect(after[2]).toEqual(days[2]);
  });

  test('ten people press Book on the same time, and one gets it', async () => {
    const families = [];
    for (let i = 0; i < 10; i++)
      families.push(await addFarmer(manager, `Farmer ${i}`, String(7000200001 + i)));
    const start = (await times(families[0]!.fieldId, inDays(1)))[0]!.free!.start;
    const answers = await Promise.all(
      families.map((family) => manager('POST', '/bookings', seedDrill(family, { start }))),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    expect(answers.find((answer) => answer.status === 409)!.body.code).toBe('TIME_TAKEN');
    expect([await rows('bookings'), await rows('messages')]).toEqual([1, 1]);
  });

  test('a full week is said plainly, and nothing is saved', async () => {
    const one = await addFarmer(manager, 'One', '7000200001');
    await manager('POST', '/calendar/rain', { from: inDays(0), until: inDays(8) });
    expect((await times(one.fieldId)).every((day) => day.free === null)).toBe(true);
    const { status, body } = await manager('POST', '/bookings', seedDrill(one));
    expect([status, body.code]).toEqual([409, 'FULL']);
    expect(await rows('bookings')).toBe(0);
  });

  test('a cancelled booking gives its time back, once and with a reason', async () => {
    const one = await addFarmer(manager, 'One', '7000200001');
    const before = await times(one.fieldId);
    const { id } = (await manager('POST', '/bookings', seedDrill(one))).body;
    const cancel = async (reason: string) =>
      (await manager('POST', `/bookings/${id}/cancel`, { reason })).status;
    expect(await cancel('  ')).toBe(400);
    expect(await cancel('Farmer asked')).toBe(200);
    expect(await cancel('Again')).toBe(409);
    expect(await times(one.fieldId)).toEqual(before);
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
    day: inDays(80),
    families: list,
  });

  test('gives twenty different times after those already booked, and one message each', async () => {
    const earlier = await addFarmer(manager, 'Asked Earlier', '7000200001');
    const first = await manager(
      'POST',
      '/bookings',
      seedDrill(earlier, { rentalTypeId: RENTAL.HARVESTER, day: inDays(80) }),
    );
    const { status, body } = await manager('POST', '/bookings/group', order(await families(20)));
    expect(status).toBe(201);
    const starts = body.map((b: { time: { start: string } }) => b.time.start) as string[];
    // One operator in this test, so nobody shares a time, and the earlier promise stays.
    expect(new Set([first.body.time.start, ...starts]).size).toBe(21);
    expect([...starts].sort()).toEqual(starts);
    expect(new Set(body.map((b: { token: number }) => b.token)).size).toBe(20);
    expect(await rows('messages')).toBe(1 + 20);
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

  test('ringing ten times at once is one request with the first time kept', async () => {
    await Promise.all(Array.from({ length: 10 }, () => manager('POST', '/requests', missedCall)));
    const before = (await manager('GET', '/requests')).body;
    expect(before.total).toBe(1);
    expect(before.rows[0].times_called).toBe(10);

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
