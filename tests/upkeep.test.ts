import { beforeEach, describe, expect, test } from 'vitest';
import { atHour } from '../shared/days.ts';
import { today } from '../server/clock.ts';
import { db } from '../server/db.ts';
import {
  addFarmer,
  inDays,
  logInAs,
  PHONES,
  RENTAL,
  seedDrill,
  useApp,
  type Person,
} from './helpers.ts';

useApp();
const TR1 = 1;
let manager: Person;
let mechanic: Person;
beforeEach(async () => {
  [manager, mechanic] = await Promise.all([logInAs('MANAGER'), logInAs('MECHANIC')]);
});

const machine = async (id: number) =>
  (await mechanic('GET', '/upkeep/machines')).body.find((one: { id: number }) => one.id === id);
const report = (machineId: number, as = manager) =>
  as('POST', '/upkeep/breakdowns', { machineId, problem: 'BELT', note: '' });
async function book(name: string, phone: string, extra: object = {}) {
  const family = await addFarmer(manager, name, phone);
  const { body } = await manager('POST', '/bookings', seedDrill(family, extra));
  return { ...family, ...body } as { id: number; fieldId: number; farmerId: number };
}
const jobOf = (bookingId: number) =>
  db
    .selectFrom('jobs as j')
    .innerJoin('calendar_blocks as c', 'c.job_id', 'j.id')
    .innerJoin('machines as m', 'm.id', 'c.machine_id')
    .select(['j.id', 'j.planned_start', 'm.code'])
    .where('j.booking_id', '=', bookingId)
    .where('m.type', '=', 'TRACTOR')
    .executeTakeFirst();
const part = async (extra: object = {}) =>
  (
    await mechanic('POST', '/upkeep/parts', {
      name: 'Fan belt',
      machineType: 'TRACTOR',
      minStock: 2,
      rupees: 450,
      ...extra,
    })
  ).body.id as number;
const bought = (id: number, quantity: number, rupees: number) =>
  mechanic('POST', `/upkeep/parts/${id}/bought`, { quantity, rupees });

describe('a breakdown', () => {
  test('reaches the mechanic at once, and is one breakdown however often it is told', async () => {
    const both = await Promise.all([report(TR1), report(TR1)]);
    expect(both.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect((await machine(TR1)).breakdown).toMatchObject({ problem: 'Belt', ready_on: inDays(1) });
    const sent = await db.selectFrom('messages').select(['kind', 'to_phone']).execute();
    expect(sent).toEqual([{ kind: 'BREAKDOWN', to_phone: PHONES.MECHANIC }]);
  });

  test('another free machine takes over at the same time, without a message', async () => {
    const { id } = await book('Ramesh Patidar', '7000200001');
    const before = await jobOf(id);
    expect(before!.code).toBe('TR-1');
    const { id: breakdown } = (await report(TR1), (await machine(TR1)).breakdown);
    const { body } = await mechanic('POST', `/upkeep/breakdowns/${breakdown}/ready-on`, {
      readyOn: inDays(3),
    });
    expect(body).toEqual({ moved: [], cancelled: [], sameTime: 1 });
    expect(await jobOf(id)).toMatchObject({ planned_start: before!.planned_start, code: 'TR-2' });
  });

  test('without another machine only its jobs before the repair day move', async () => {
    await db.updateTable('machines').set({ active: false }).where('code', 'like', 'HV-2').execute();
    const harvest = { rentalTypeId: RENTAL.HARVESTER };
    const soon = await book('Ramesh Patidar', '7000200001', harvest);
    const later = await book('Suresh Jat', '7000200002', { ...harvest, day: inDays(4) });
    const harvester = (await mechanic('GET', '/upkeep/machines')).body.find(
      (one: { code: string }) => one.code === 'HV-1',
    );
    expect(harvester.jobsAhead).toBe(2);
    await report(harvester.id);
    const { id } = (await machine(harvester.id)).breakdown;
    const { body } = await mechanic('POST', `/upkeep/breakdowns/${id}/ready-on`, {
      readyOn: inDays(3),
    });
    expect(body.moved).toMatchObject([{ bookingId: soon.id }]);
    expect(body.moved[0].after.start).toBe(atHour(inDays(3), 6).toISOString());
    const [untouched] = await db
      .selectFrom('jobs')
      .select('planned_start')
      .where('booking_id', '=', later.id)
      .execute();
    expect(untouched!.planned_start).toEqual(atHour(inDays(4), 6));
  });

  test('told from the field with nothing done, the job goes to another machine', async () => {
    const operator = await logInAs('OPERATOR');
    const booking = await book('Ramesh Patidar', '7000200001');
    const job = (await jobOf(booking.id))!;
    const times = { planned_start: atHour(today(), 0), planned_end: atHour(today(), 2) };
    await db.updateTable('jobs').set(times).where('id', '=', job.id).execute();
    await db
      .updateTable('calendar_blocks')
      .set({ starts_at: times.planned_start, ends_at: times.planned_end })
      .where('job_id', '=', job.id)
      .execute();
    await operator('POST', `/my/jobs/${job.id}/start`, { meterStart: 1200 });
    const tell = (machineId: number) =>
      operator('POST', `/my/jobs/${job.id}/breakdown`, {
        machineId,
        problem: 'ENGINE',
        nothingDone: true,
      });
    expect((await tell(5)).status).toBe(400);
    expect((await tell(TR1)).status).toBe(200);
    expect((await machine(TR1)).breakdown).toMatchObject({ village: 'Sanwer' });
    const [now] = await db
      .selectFrom('jobs')
      .select(['id', 'status'])
      .where('booking_id', '=', booking.id)
      .where('status', '<>', 'CALLED_OFF')
      .execute();
    expect(now).toMatchObject({ status: 'PLANNED' });
    expect(now!.id).not.toBe(job.id);
    const kinds = await db.selectFrom('messages').select('kind').orderBy('id').execute();
    expect(kinds.map((one) => one.kind)).toEqual(['BOOKED', 'BREAKDOWN', 'MOVED']);
  });

  test('repaired: free again at once, parts leave the store, and the cost is on the machine', async () => {
    const belt = await part();
    await bought(belt, 3, 450);
    await report(TR1);
    const { id } = (await machine(TR1)).breakdown;
    const fix = (quantity: number) =>
      mechanic('POST', `/upkeep/breakdowns/${id}/repaired`, {
        parts: [{ partId: belt, quantity }],
        shopRupees: 350.5,
      });
    // More than there are: nothing is saved, and the machine stays broken.
    expect((await fix(4)).status).toBe(409);
    expect((await machine(TR1)).breakdown).not.toBeNull();
    expect((await fix(2)).status).toBe(200);
    expect(await machine(TR1)).toMatchObject({ breakdown: null, spent_paise: 90_000 + 35_050 });
    expect((await mechanic('GET', '/upkeep/parts')).body).toMatchObject([{ stock: 1, toBuy: 1 }]);
    const blocks = await db
      .selectFrom('calendar_blocks')
      .select('id')
      .where('reason', '=', 'REPAIR')
      .where('ends_at', '>', new Date(Date.now() + 1000))
      .execute();
    expect(blocks).toEqual([]);
  });
});

describe('service by engine hours', () => {
  test('is due after 250 hours, says how far over it is, and starts again when done', async () => {
    const service = (meterReading: number) =>
      mechanic('POST', `/upkeep/machines/${TR1}/service`, { meterReading, labourRupees: 800 });
    expect((await service(1000)).status).toBe(200);
    expect((await machine(TR1)).service).toMatchObject({ dueAt: 1250, hoursLeft: 250 });
    const { id } = await book('Ramesh Patidar', '7000200001');
    const job = (await jobOf(id))!;
    await db.updateTable('jobs').set({ meter_start: 1330 }).where('id', '=', job.id).execute();
    expect((await machine(TR1)).service).toMatchObject({ hoursLeft: -80 });
    expect((await service(1300)).status).toBe(400);
    expect((await service(1335)).status).toBe(200);
    expect(await machine(TR1)).toMatchObject({
      service: { dueAt: 1585, hoursLeft: 250 },
      spent_paise: 160_000,
    });
  });

  test('names the day when the booked jobs use up the hours', async () => {
    await db
      .updateTable('machines')
      .set({ service_every_hours: 1 })
      .where('id', '=', TR1)
      .execute();
    await book('Ramesh Patidar', '7000200001', { day: inDays(2) });
    expect((await machine(TR1)).service.dueOn).toBe(inDays(2));
  });
});

test('the store is always bought minus used, and history cannot be changed', async () => {
  const belt = await part();
  await Promise.all([bought(belt, 2, 450), bought(belt, 3, 500)]);
  expect((await mechanic('GET', '/upkeep/parts')).body).toMatchObject([{ stock: 5, toBuy: 0 }]);
  expect((await mechanic('POST', '/upkeep/parts', { name: 'fan belt' })).status).toBe(400);
  await expect(db.updateTable('stock_moves').set({ quantity: 50 }).execute()).rejects.toThrow(
    'cannot be changed',
  );
});

describe('the owner and the machines', () => {
  test('adds, renames, removes and brings back. Nobody else can', async () => {
    const owner = await logInAs('OWNER');
    const input = { type: 'TRACTOR', name: 'Swaraj 744' };
    expect((await manager('POST', '/machines', input)).status).toBe(403);
    const { id, code } = (await owner('POST', '/machines', input)).body;
    expect(code).toBe('TR-9');
    await owner('PUT', `/machines/${id}`, { name: 'Swaraj 855' });
    await owner('DELETE', `/machines/${id}`);
    expect(await machine(id)).toMatchObject({ name: 'Swaraj 855', active: false });
    await owner('POST', `/machines/${id}/bring-back`);
    expect(await machine(id)).toMatchObject({ active: true });
  });

  test('a machine with jobs left stays', async () => {
    const owner = await logInAs('OWNER');
    await book('Ramesh Patidar', '7000200001');
    const answer = await owner('DELETE', `/machines/${TR1}`);
    expect([answer.status, answer.body.code]).toEqual([409, 'JOBS_LEFT']);
  });
});
