import { sql } from 'kysely';
import { DRIVEN, type MachineType } from '@shared/labels.ts';
import { addDays, atHour } from '@shared/days.ts';
import { today } from '../clock.ts';
import { db } from '../db.ts';

/** Diesel is compared over a week, because one tank lasts more than one job. */
const DAYS = 7;
/** A machine needs a check when it uses this many times what is normal for its kind. */
const TOO_MUCH = 1.5;
/** With fewer machines of a kind at work, there is no normal to compare with. */
const ENOUGH = 3;

const sum = (values: number[]) =>
  Math.round(values.reduce((total, value) => total + value, 0) * 10) / 10;

/** Half of the machines use less than this and half use more, so one bad machine cannot move it. */
function middle(values: number[]) {
  if (values.length < ENOUGH) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

/** Where the diesel went: for each machine its jobs of the week, their fills and engine hours. */
export async function dieselWeek() {
  const from = atHour(addDays(today(), 1 - DAYS), 0);
  const lately = sql<number>`(SELECT id FROM jobs WHERE finished_at >= ${from}
    UNION SELECT job_id FROM diesel_fills WHERE filled_at >= ${from})`;
  const [machines, jobs, fills] = await Promise.all([
    db
      .selectFrom('machines')
      .select(['id', 'code'])
      .select((eb) => eb.ref('type').$castTo<MachineType>().as('type'))
      .where('type', 'in', DRIVEN)
      .orderBy('id')
      .execute(),
    db
      .selectFrom('jobs as j')
      .innerJoin('bookings as b', 'b.id', 'j.booking_id')
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('fields as x', 'x.id', 'b.field_id')
      .innerJoin('villages as v', 'v.id', 'x.village_id')
      .select(['j.id', 'f.name as farmer', 'v.name as village'])
      .select([
        sql<number | null>`j.meter_end - j.meter_start`.as('hours'),
        // A job called off after its tank was filled is no longer in the calendar.
        sql<number>`coalesce(
          (SELECT c.machine_id FROM calendar_blocks c JOIN machines m ON m.id = c.machine_id
            WHERE c.job_id = j.id AND m.type IN (${sql.join(DRIVEN)})),
          (SELECT min(d.machine_id) FROM diesel_fills d WHERE d.job_id = j.id))`.as('machine_id'),
      ])
      .where('j.id', 'in', lately)
      .orderBy('j.planned_start', 'desc')
      .execute(),
    db
      .selectFrom('diesel_fills as d')
      .innerJoin('users as u', 'u.id', 'd.filled_by')
      .select(['d.id', 'd.job_id', 'd.litres', 'd.filled_at', 'u.name as operator'])
      .where('d.job_id', 'in', lately)
      .orderBy('d.filled_at')
      .execute(),
  ]);
  const used = machines.flatMap((machine) => {
    const work = jobs
      .filter((job) => job.machine_id === machine.id)
      .map((job) => {
        const own = fills.filter((fill) => fill.job_id === job.id);
        return { ...job, litres: sum(own.map((fill) => fill.litres)), fills: own };
      });
    if (!work.length) return [];
    // Diesel for a job still going on has no engine hours yet, so it would look like too much.
    const finished = work.filter((job) => job.hours !== null);
    const litres = sum(finished.map((job) => job.litres));
    const hours = sum(finished.map((job) => job.hours!));
    return [{ ...machine, litres, hours, perHour: litres && hours ? litres / hours : null, work }];
  });
  const normalFor = (type: MachineType) =>
    middle(used.flatMap((one) => (one.type === type && one.perHour ? [one.perHour] : [])));
  return used
    .map((one) => {
      const normal = normalFor(one.type);
      const above = (litres: number, hours: number | null) =>
        !!normal && !!hours && litres > hours * normal * TOO_MUCH;
      const tooMuch = above(one.litres, one.hours);
      return {
        ...one,
        normal,
        needed: normal && Math.round(one.hours * normal),
        tooMuch,
        // Inside a marked machine, the jobs that explain it.
        work: one.work.map((job) => ({ ...job, tooMuch: tooMuch && above(job.litres, job.hours) })),
      };
    })
    .sort((a, b) => Number(b.tooMuch) - Number(a.tooMuch));
}
