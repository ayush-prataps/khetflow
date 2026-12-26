import { INDIA } from './format.ts';

/** The working day in hours, the same for every machine and operator. */
export const DAY_STARTS = 6;
export const DAY_ENDS = 19;
/** Bookings get a time once their first day is this close. */
export const PLAN_AHEAD_DAYS = 7;
/** The Plan page shows this many days side by side. */
export const DAYS_SHOWN = 7;

const MINUTE = 60_000;
const SHORTEST_GAP = 30 * MINUTE;

/** 6 on '2026-12-27' is 6 am that day in India, which has no summer time to worry about. */
export const atHour = (day: string, hour: number) =>
  new Date(Date.parse(`${day}T00:00:00+05:30`) + hour * 60 * MINUTE);

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** The first day a booking can be given a time, or null for tools, which never need one. */
export const timeGivenFrom = (unit: string, wantedFrom: string) =>
  unit === 'DAY' ? null : addDays(wantedFrom, -PLAN_AHEAD_DAYS);

/** The day in India that a moment falls on, as 'YYYY-MM-DD'. */
export const dayOf = (at: string | Date) =>
  new Date(at).toLocaleDateString('en-CA', { timeZone: INDIA });

interface Busy {
  from: string | Date;
  to: string | Date;
  /** Drive from the job before, which also keeps the machine and operator busy. */
  driveMinutes: number;
}

/** The gaps of half an hour or more between two moments, with drive time already taken off. */
export function freeTimes(busy: Busy[], from: Date, to: Date): { from: Date; to: Date }[] {
  const free: { from: Date; to: Date }[] = [];
  let since = from.getTime();
  const blocks = busy
    .map((block) => ({
      from: new Date(block.from).getTime() - block.driveMinutes * MINUTE,
      to: new Date(block.to).getTime(),
    }))
    .sort((a, b) => a.from - b.from);
  for (const block of [...blocks, { from: to.getTime(), to: to.getTime() }]) {
    const until = Math.min(block.from, to.getTime());
    if (until - since >= SHORTEST_GAP) free.push({ from: new Date(since), to: new Date(until) });
    since = Math.max(since, block.to);
  }
  return free;
}
