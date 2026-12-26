import { sql } from 'kysely';
import { DRIVEN } from '@shared/labels.ts';
import { addDays, atHour } from '@shared/plan.ts';
import { today } from '../clock.ts';
import { db } from '../db.ts';

/** Diesel is compared over a week, because one tank lasts more than one job. */
const DAYS = 7;

/** Where the diesel went: litres against engine hours for each machine, and every single fill. */
export async function dieselWeek() {
  const from = atHour(addDays(today(), 1 - DAYS), 0);
  const [machines, fills] = await Promise.all([
    db
      .selectFrom('machines as m')
      .select(['m.id', 'm.code', 'm.name'])
      .select([
        sql<number>`coalesce((SELECT sum(d.litres) FROM diesel_fills d
          WHERE d.machine_id = m.id AND d.filled_at >= ${from}), 0)`.as('litres'),
        sql<number>`(SELECT count(*) FROM diesel_fills d
          WHERE d.machine_id = m.id AND d.filled_at >= ${from})::int`.as('fills'),
        sql<number>`coalesce((SELECT sum(j.meter_end - j.meter_start) FROM jobs j
          JOIN calendar_blocks c ON c.job_id = j.id
          WHERE c.machine_id = m.id AND j.finished_at >= ${from}), 0)`.as('hours'),
      ])
      .where('m.type', 'in', DRIVEN)
      .where('m.active', '=', true)
      .orderBy('m.id')
      .execute(),
    db
      .selectFrom('diesel_fills as d')
      .innerJoin('machines as m', 'm.id', 'd.machine_id')
      .innerJoin('users as u', 'u.id', 'd.filled_by')
      .innerJoin('jobs as j', 'j.id', 'd.job_id')
      .innerJoin('bookings as b', 'b.id', 'j.booking_id')
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('fields as x', 'x.id', 'b.field_id')
      .innerJoin('villages as v', 'v.id', 'x.village_id')
      .select(['d.id', 'd.job_id', 'd.litres', 'd.filled_at', 'm.code', 'u.name as operator'])
      .select(['f.name as farmer', 'v.name as village'])
      .where('d.filled_at', '>=', from)
      .orderBy('d.filled_at', 'desc')
      .execute(),
  ]);
  return { days: DAYS, machines, fills };
}
