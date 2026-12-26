import { INDIA } from './format.ts';

/** The working day in hours, the same for every machine and operator. */
export const DAY_STARTS = 6;
export const DAY_ENDS = 19;
/** The Calendar and every choice of a time show this many days side by side. */
export const DAYS_SHOWN = 7;
/** A job that rain, a breakdown or an absent operator pushes out gets a new time this soon, or none. */
export const MOVE_WITHIN_DAYS = 7;

const MINUTE = 60_000;

/** 6 on '2026-12-27' is 6 am that day in India, which has no summer time to worry about. */
export const atHour = (day: string, hour: number) =>
  new Date(Date.parse(`${day}T00:00:00+05:30`) + hour * 60 * MINUTE);

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The day in India that a moment falls on, as 'YYYY-MM-DD'. */
export const dayOf = (at: string | Date) =>
  new Date(at).toLocaleDateString('en-CA', { timeZone: INDIA });
