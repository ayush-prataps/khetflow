// Job sums, used by the operator's phone and by the server, so the farmer signs what the bill says.
import type { Crop, RentalUnit } from './labels.ts';

export interface Recorded {
  unit: RentalUnit;
  ratePaise: number;
  meterStart: number;
  meterEnd: number;
  acres: number;
  /** Hours the engine ran while the machine was stuck. Written on the bill, never charged. */
  stuckHours: number;
}

const SHORTEST_JOB = 30;
/** How long a field takes, in steps of 15 minutes. */
export const jobMinutes = (acres: number, perAcre: number) =>
  Math.max(SHORTEST_JOB, Math.ceil((acres * perAcre) / 15) * 15);

/** Works in whole hundredths, so no decimal ever drifts. Half a paisa rounds up. */
export function chargeFor(job: Recorded) {
  const hundredths = (value: number) => Math.round(value * 100);
  const engine = hundredths(job.meterEnd) - hundredths(job.meterStart);
  const worked = engine - hundredths(job.stuckHours);
  const quantity = job.unit === 'HOUR' ? worked : hundredths(job.acres);
  return {
    engineHours: engine / 100,
    workedHours: worked / 100,
    quantity: quantity / 100,
    amountPaise: Math.round((quantity * job.ratePaise) / 100),
  };
}

/** How long a machine was stuck, in minutes, as one tap. */
export const STUCK_MINUTES = {
  0: 'No',
  15: '15 min',
  30: '30 min',
  45: '45 min',
  60: '1 hour',
  90: '1½ hours',
  120: '2 hours',
  180: '3 hours',
  240: '4 hours',
};
export type StuckMinutes = `${keyof typeof STUCK_MINUTES}`;

/** A machine cannot run this long between two jobs, so a bigger jump is a typing mistake. */
const LARGEST_JUMP = 100;
/** Says what is wrong with a start reading, given the machine's last one. */
export function meterProblem(reading: number, last: number | null) {
  if (last === null) return null;
  if (reading < last) return `The last reading was ${last}. It cannot go down`;
  if (reading > last + LARGEST_JUMP)
    return `The last reading was ${last}. Check the hour meter again`;
  return null;
}

/** Kharif is sown in the monsoon, Rabi in winter. '2026-12-27' is in Rabi 2026-27. */
export function seasonOf(day: string) {
  const [year, month] = day.split('-').map(Number) as [number, number];
  if (month >= 6 && month <= 10) return `Kharif ${year}`;
  const sown = month >= 11 ? year : year - 1;
  return `Rabi ${sown}-${String(sown + 1).slice(2)}`;
}
/** The first day of that season. */
export function seasonStart(day: string) {
  const [year, month] = day.split('-').map(Number) as [number, number];
  if (month >= 6 && month <= 10) return `${year}-06-01`;
  return `${month >= 11 ? year : year - 1}-11-01`;
}

/** An operator is paid for every hour the engine ran, stuck time too: they were there. */
export const payFor = (engineHours: number, perHourPaise: number) =>
  Math.round((Math.round(engineHours * 100) * perHourPaise) / 100);

/** A tractor and what it pulls earned the money together. The shares always add up to the whole. */
export const splitEqually = (paise: number, ways: number) =>
  Array.from({ length: ways }, (_, i) => Math.floor(paise / ways) + (i < paise % ways ? 1 : 0));

/** What most fields have now, filled in first so staff only change the few that differ. */
export const usualCrop = (day: string): Crop =>
  seasonOf(day).startsWith('Rabi') ? 'WHEAT' : 'SOYBEAN';
