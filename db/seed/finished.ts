import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chargeFor } from '@shared/job.ts';
import { DRIVEN, type RentalUnit } from '@shared/labels.ts';
import { addDays, atHour, dayOf } from '@shared/days.ts';
import { now, today } from '../../server/clock.ts';
import { config } from '../../server/config.ts';
import { db } from '../../server/db.ts';
import { createBookings } from '../../server/rules/bookings.ts';
import { saveFile } from '../../server/rules/files.ts';
import { addDiesel, finishJob, startJob } from '../../server/rules/jobs.ts';
import type { CurrentUser } from '../../server/rules/login.ts';
import { operatorPay, payOperator } from '../../server/rules/money-out.ts';
import { meterAtStart, STORY_FARMERS } from './people.ts';

/** What was booked on each of the last three days, oldest first. */
const LAST_DAYS = [
  ['ROTAVATOR', 'SEED_DRILL', 'HARVESTER', 'ROTAVATOR'],
  ['SEED_DRILL', 'ROTAVATOR', 'HARVESTER', 'SEED_DRILL', 'ROTAVATOR'],
  ['ROTAVATOR', 'HARVESTER', 'SEED_DRILL', 'HARVESTER', 'ROTAVATOR'],
];
/** Days ago, and what was booked for that day: the harvest at the end of October, then the sowing. */
const SEASON: [number, string[]][] = [
  [61, ['HARVESTER', 'HARVESTER', 'ROTAVATOR']],
  [54, ['HARVESTER', 'ROTAVATOR', 'ROTAVATOR', 'HARVESTER']],
  [47, ['ROTAVATOR', 'SEED_DRILL', 'ROTAVATOR', 'HARVESTER']],
  [43, ['SEED_DRILL', 'SEED_DRILL', 'ROTAVATOR', 'SEED_DRILL', 'ROTAVATOR']],
  [40, ['SEED_DRILL', 'ROTAVATOR', 'SEED_DRILL', 'SEED_DRILL']],
  [36, ['SEED_DRILL', 'SEED_DRILL', 'SEED_DRILL', 'ROTAVATOR', 'HARVESTER']],
  [33, ['SEED_DRILL', 'ROTAVATOR', 'SEED_DRILL', 'ROTAVATOR']],
  [29, ['SEED_DRILL', 'SEED_DRILL', 'ROTAVATOR', 'HARVESTER']],
  [25, ['ROTAVATOR', 'SEED_DRILL', 'SEED_DRILL']],
  [20, ['SEED_DRILL', 'ROTAVATOR', 'HARVESTER', 'SEED_DRILL']],
  [15, ['ROTAVATOR', 'SEED_DRILL', 'ROTAVATOR']],
  [10, ['SEED_DRILL', 'HARVESTER', 'ROTAVATOR']],
  [6, ['ROTAVATOR', 'SEED_DRILL', 'ROTAVATOR']],
];
/** The owner pays the operators after these days of work. */
const PAY_AFTER = [33, 15];

/** They have work left on their phones at any hour, so the job sheet can be shown. */
const STILL_WORKING = ['Bhagwan Damor', 'Jitendra Rajput'];

const asset = (name: string) => readFileSync(new URL(name, import.meta.url));

/** Runs the app's own rules as if it were that moment, so the records look like they really happened. */
export async function asIfAt<T>(moment: Date, work: () => Promise<T>) {
  const before = config.appNow;
  config.appNow = moment.toISOString();
  try {
    return await work();
  } finally {
    config.appNow = before;
  }
}

async function addCall(phone: string, received_at: Date) {
  const call = await db
    .insertInto('requests')
    .values({ source: 'CALL', phone, received_at })
    .returning('id')
    .executeTakeFirstOrThrow();
  return call.id;
}

/** Farmers who are not in a group, with a field of a usual size. */
const usualFarmers = () =>
  db
    .selectFrom('farmers as f')
    .innerJoin('fields as x', 'x.farmer_id', 'f.id')
    .select(['f.id', 'f.phone', 'x.id as field_id'])
    .where('f.group_id', 'is', null)
    .where('x.said_unit', '=', 'BIGHA')
    .where('x.area_acres', '>=', 2)
    .where('x.area_acres', '<=', 4)
    // The first half is for the bookings of today and later, so nobody books the same thing twice.
    .where('f.id', '>', 250)
    .where('f.id', '<=', STORY_FARMERS)
    .orderBy('x.id')
    .execute();

/** The season so far: each day booked the evening before, worked, signed and put on the bills. */
export async function workTheSeason(manager: CurrentUser, owner: CurrentUser) {
  const rentals = await db.selectFrom('rental_types').select(['id', 'code']).execute();
  const farmers = await usualFarmers();
  let next = 0;
  for (const [ago, codes] of SEASON) {
    const day = addDays(today(), -ago);
    await asIfAt(atHour(addDays(day, -1), 18), async () => {
      for (const code of codes) {
        const farmer = farmers[(next++ * 5) % farmers.length]!;
        await createBookings(manager, {
          requestId: await addCall(farmer.phone, atHour(addDays(day, -1), 8 + (next % 9))),
          source: 'CALL',
          rentalTypeId: rentals.find((rental) => rental.code === code)!.id,
          crop: code === 'HARVESTER' ? 'SOYBEAN' : 'WHEAT',
          day,
          families: [{ farmerId: farmer.id, fieldId: farmer.field_id }],
        });
      }
    });
    await asIfAt(atHour(addDays(day, 2), 5), async () => {
      await finishPastJobs({ asPlanned: true });
      if (!PAY_AFTER.includes(ago)) return;
      for (const person of await operatorPay())
        if (person.left_paise) await payOperator(owner, person.id, person.left_paise / 100);
    });
  }
}

/** Bookings that were asked for before today. The first is Ramesh Patidar's, whom the demo follows. */
export async function bookLastDays(manager: CurrentUser) {
  const first = addDays(today(), -LAST_DAYS.length);
  const rentals = await db.selectFrom('rental_types').select(['id', 'code']).execute();
  const farmers = await usualFarmers();
  const orders = LAST_DAYS.flatMap((codes, i) =>
    codes.map((code) => ({ code, day: addDays(first, i) })),
  );
  await asIfAt(atHour(addDays(first, -1), 18), async () => {
    const [ramesh] = await db
      .selectFrom('farmers as f')
      .innerJoin('fields as x', 'x.farmer_id', 'f.id')
      .select(['f.id', 'f.phone', 'x.id as field_id'])
      .where('f.id', '=', 1)
      .execute();
    for (const [i, { code, day }] of orders.entries()) {
      const farmer = i === 0 ? ramesh! : farmers[(i * 7) % farmers.length]!;
      await createBookings(manager, {
        requestId: await addCall(farmer.phone, atHour(addDays(first, -1), 8 + i)),
        source: 'CALL',
        rentalTypeId: rentals.find((rental) => rental.code === code)!.id,
        crop: code === 'HARVESTER' ? 'OTHER' : 'WHEAT',
        day,
        families: [{ farmerId: farmer.id, fieldId: farmer.field_id }],
      });
    }
  });
}

/** The first job whose time is over and that nobody has recorded yet. */
const nextPastJob = () =>
  db
    .selectFrom('jobs as j')
    .innerJoin('bookings as b', 'b.id', 'j.booking_id')
    .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
    .innerJoin('calendar_blocks as o', 'o.job_id', 'j.id')
    .innerJoin('users as u', 'u.id', 'o.operator_id')
    .innerJoin('calendar_blocks as c', 'c.job_id', 'j.id')
    .innerJoin('machines as m', 'm.id', 'c.machine_id')
    .select(['j.id', 'j.planned_start', 'j.planned_end', 'b.acres', 'b.unit', 'b.rate_paise'])
    .select(['f.name as farmer', 'm.id as machine_id', 'u.id as operator_id', 'u.name as operator'])
    .where('m.type', 'in', DRIVEN)
    .where('j.status', '=', 'PLANNED')
    .where('j.planned_end', '<', now())
    .where((eb) =>
      eb.or([
        eb('u.name', 'not in', STILL_WORKING),
        eb('j.planned_start', '<', atHour(today(), 0)),
      ]),
    )
    .orderBy('j.planned_start')
    .orderBy('j.id')
    .executeTakeFirst();

/** Hour meters go on from job to job. */
const meters = new Map<number, number>();

/**
 * Every job whose time is over, recorded by its operator through the job sheet. One at a time,
 * because a finished harvest books a straw reaper, whose own time may be over by now too.
 */
export async function finishPastJobs({ asPlanned = false } = {}) {
  const yesterday = addDays(today(), -1);
  let disputes = 0;
  for (let i = 0; ; i++) {
    const job = await nextPastJob();
    if (!job) return;
    const day = dayOf(job.planned_start);
    const operator: CurrentUser = { id: job.operator_id, name: job.operator, role: 'OPERATOR' };
    // Yesterday two farmers did not confirm: one disagreed about the stuck time, one was not there.
    const answer =
      !asPlanned && day === yesterday && disputes < 2
        ? (['NOT_RIGHT', 'NOT_HERE'] as const)[disputes++]!
        : 'AGREED';
    /** Half an hour stuck, and later far more diesel than the engine could have used. */
    const odd = !asPlanned && i === 4;
    const stuckHours = answer === 'NOT_RIGHT' ? 1 : odd ? 0.5 : 0;
    const acres = Math.round(job.acres! * (i % 3 ? 0.95 : 0.9) * 10) / 10;
    const meterStart = meters.get(job.machine_id) ?? meterAtStart(job.machine_id);
    const ran = Math.round(acres * (job.unit === 'HOUR' ? 0.9 : 0.6) * 10) / 10 + stuckHours;
    const meterEnd = Math.round((meterStart + ran) * 10) / 10;
    meters.set(job.machine_id, meterEnd);

    const started = new Date(+job.planned_start + 5 * 60_000);
    const fill = (litres: number) =>
      addDiesel(operator, job.id, { entryId: randomUUID(), litres, secondsAgo: 0 });
    await asIfAt(started, async () => {
      await startJob(operator, job.id, { meterStart, secondsAgo: 0 });
      await fill(Math.round(ran * 5));
    });
    if (odd) await asIfAt(new Date(+started + 90 * 60_000), () => fill(45));
    const finished = new Date(Math.min(+started + ran * 3_600_000, +now() - 60_000));
    await asIfAt(finished, async () => {
      const agreed = answer === 'AGREED';
      const photo = await saveFile(
        operator,
        'FIELD_PHOTO',
        asset(`./field-${job.unit === 'HOUR' ? 1 : 2}.jpg`),
      );
      const signature =
        agreed && (await saveFile(operator, 'SIGNATURE', asset(`./sign-${(i % 3) + 1}.png`)));
      const work = { meterStart, meterEnd, acres, stuckHours, leftAcres: 0 };
      const { amountPaise } = chargeFor({
        ...work,
        unit: job.unit as RentalUnit,
        ratePaise: job.rate_paise,
      });
      await finishJob(operator, job.id, {
        ...work,
        answer,
        photoFileId: photo.id,
        signerName: agreed ? job.farmer : null,
        signatureFileId: signature ? signature.id : null,
        note: answer === 'NOT_RIGHT' ? 'Says the tractor was stuck for 2 hours, not 1' : null,
        shownAmountPaise: amountPaise,
        secondsAgo: 0,
      });
    });
  }
}
