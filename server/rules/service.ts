import { sql } from 'kysely';

// When a machine needs its service, read from its own hour meter. For queries on "machines as m".

/** The latest reading an operator or the mechanic wrote down. */
export const meterNow = sql<number | null>`greatest(
  (SELECT max(coalesce(j.meter_end, j.meter_start)) FROM calendar_blocks c
    JOIN jobs j ON j.id = c.job_id WHERE c.machine_id = m.id),
  (SELECT max(s.meter_reading) FROM service_records s WHERE s.machine_id = m.id))`;

/** Hours count from the last service. A machine without one counts from its first reading here. */
export const countedFrom = sql<number | null>`coalesce(
  (SELECT max(s.meter_reading) FROM service_records s WHERE s.machine_id = m.id),
  (SELECT min(j.meter_start) FROM calendar_blocks c
    JOIN jobs j ON j.id = c.job_id WHERE c.machine_id = m.id))`;

/** Over its hours. It gets no new work until the mechanic has serviced it. */
export const overdue = sql<boolean>`
  coalesce(${meterNow} - ${countedFrom} >= m.service_every_hours, false)`;
