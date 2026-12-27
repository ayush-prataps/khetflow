// Finds a free time for a piece of work. No database here: calendar in, time out.
import { DRIVEN, type MachineType } from '@shared/labels.ts';
import { addDays, atHour, DAY_ENDS, DAY_STARTS, dayOf } from '@shared/days.ts';

const MINUTE = 60_000;
/** Times people can say and remember: 11:15 or 11:30, never 11:23. */
const quarterHour = (at: number) => Math.ceil(at / (15 * MINUTE)) * 15 * MINUTE;

export interface Work {
  bookingId: number;
  village: number;
  minutes: number;
  needs: MachineType[];
  /** Never before this moment. */
  earliest: Date;
  /** Never after this day. Without a free time by then, there is none. */
  lastDay: string;
  /** Tried first, so a farmer keeps the promised time whenever someone else can take over. */
  keepTime?: Date;
  /** Machines holding this job now. They are chosen again if they are free. */
  keepMachines?: number[];
}

export interface Block {
  from: number;
  to: number;
  /** Where the job is. Rain, leave and repairs have no place, so no drive time. */
  village: number | null;
  /** The booking this block is for, shared by its machines and its operator. */
  bookingId: number | null;
}
export interface Machine {
  id: number;
  type: MachineType;
  /** Over its service hours: no new work, but jobs already promised on it may stay with it. */
  overdue: boolean;
  blocks: Block[];
}
export interface Operator {
  id: number;
  blocks: Block[];
}
export interface Calendar {
  machines: Machine[];
  operators: Operator[];
  driveMinutes: (from: number, to: number) => number;
}
export interface Place {
  start: Date;
  end: Date;
  machineIds: number[];
  operatorId: number;
}

/**
 * The first time when every machine the work needs and an operator are free, with time to drive there
 * and on to the next job. Nothing already in the calendar is ever moved for it.
 */
export function findPlace(work: Work, calendar: Calendar): Place | null {
  const kept = work.keepTime && placeAt(work.keepTime, work, calendar);
  if (kept) return kept;
  const useful = [
    ...calendar.machines.filter((machine) => work.needs.includes(machine.type)),
    ...calendar.operators,
  ];
  // A machine or operator becomes free only when a block ends, so no other times need trying.
  const freedAt = [
    ...new Set(
      useful.flatMap(({ blocks }) =>
        blocks.map((block) => quarterHour(block.to + drive(block, work, calendar))),
      ),
    ),
  ].sort((a, b) => a - b);
  for (let day = dayOf(work.earliest); day <= work.lastDay; day = addDays(day, 1)) {
    const opens = Math.max(+atHour(day, DAY_STARTS), +work.earliest);
    const closes = +atHour(day, DAY_ENDS);
    for (const start of [opens, ...freedAt.filter((at) => at > opens && at < closes)]) {
      const place = placeAt(new Date(start), work, calendar);
      if (place) return place;
    }
  }
  return null;
}

/** The first free start for the whole work inside the hours the farmer gave, or null. */
export function placeBetween(from: Date, to: Date, work: Work, calendar: Calendar): Place | null {
  for (let at = quarterHour(+from); at + work.minutes * MINUTE <= +to; at += 15 * MINUTE) {
    const place = placeAt(new Date(at), work, calendar);
    if (place) return place;
  }
  return null;
}

/** One day as it really is: when someone could come for this work, and when nobody can. */
export function busyAndFree(day: string, work: Work, calendar: Calendar) {
  const opens = quarterHour(Math.max(+atHour(day, DAY_STARTS), +work.earliest));
  const closes = +atHour(day, DAY_ENDS);
  const free: { from: number; to: number; free: boolean }[] = [];
  let startedBefore = false;
  for (let at = opens; at < closes; at += 15 * MINUTE) {
    const fits = !!placeAt(new Date(at), work, calendar);
    const to = at + work.minutes * MINUTE;
    if (fits && startedBefore) free.at(-1)!.to = to;
    else if (fits) free.push({ from: at, to, free: true });
    startedBefore = fits;
  }
  const all: typeof free = [];
  let since = opens;
  for (const one of [...free, { from: closes, to: closes, free: false }]) {
    if (one.from > since) all.push({ from: since, to: one.from, free: false });
    if (one.free) all.push(one);
    since = Math.max(since, one.to);
  }
  return all.map((one) => ({ ...one, from: new Date(one.from), to: new Date(one.to) }));
}

/** Writes the time down, so the next piece of work sees it as taken. */
export function takePlace(work: Work, place: Place, calendar: Calendar) {
  const block = {
    from: +place.start,
    to: +place.end,
    village: work.village,
    bookingId: work.bookingId,
  };
  for (const machine of calendar.machines)
    if (place.machineIds.includes(machine.id)) machine.blocks.push(block);
  calendar.operators.find((operator) => operator.id === place.operatorId)!.blocks.push(block);
}

/** The machines and operator for one exact time, or null if the day is over or any is missing. */
export function placeAt(at: Date, work: Work, calendar: Calendar): Place | null {
  const start = +at;
  const end = start + work.minutes * MINUTE;
  const day = dayOf(at);
  if (start < +atHour(day, DAY_STARTS) || end > +atHour(day, DAY_ENDS)) return null;
  const free = <One extends Machine | Operator>(list: One[]) =>
    list
      .filter(({ blocks }) =>
        blocks.every((block) => {
          const gap = drive(block, work, calendar);
          return block.to + gap <= start || end + gap <= block.from;
        }),
      )
      .sort((a, b) => driveTo(a, start, work, calendar) - driveTo(b, start, work, calendar));
  const isKept = ({ id }: Machine) => !!work.keepMachines?.includes(id);
  const pulledIds: number[] = [];
  for (const type of work.needs.filter((one) => !DRIVEN.includes(one))) {
    const choices = free(calendar.machines.filter((machine) => machine.type === type));
    const machine = choices.find(isKept) ?? choices[0];
    if (!machine) return null;
    pulledIds.push(machine.id);
  }
  // The tractor or harvester and its operator are chosen together, so nobody swaps without need.
  const operators = free(calendar.operators);
  const [pair] = free(
    calendar.machines
      .filter(({ type }) => DRIVEN.includes(type) && work.needs.includes(type))
      .filter((machine) => !machine.overdue || isKept(machine)),
  )
    .flatMap((machine) =>
      operators.map((operator) => ({
        machine,
        operator,
        swaps: !sameJobsThatDay(machine, operator, start),
      })),
    )
    .sort(
      (a, b) =>
        Number(a.swaps) - Number(b.swaps) || Number(isKept(b.machine)) - Number(isKept(a.machine)),
    );
  if (!pair) return null;
  return {
    start: at,
    end: new Date(end),
    machineIds: [pair.machine.id, ...pulledIds],
    operatorId: pair.operator.id,
  };
}

/** True if the two have done nothing apart that day, so working together makes neither swap. */
function sameJobsThatDay(machine: Machine, operator: Operator, at: number) {
  const day = dayOf(new Date(at));
  const jobs = (one: Machine | Operator) =>
    one.blocks
      .filter((block) => block.from >= +atHour(day, 0) && block.from < +atHour(day, 24))
      .flatMap((block) => block.bookingId ?? []);
  const [mine, theirs] = [jobs(machine), jobs(operator)];
  return mine.length === theirs.length && mine.every((job) => theirs.includes(job));
}

const drive = (block: Block, work: Work, calendar: Calendar) =>
  block.village === null ? 0 : calendar.driveMinutes(block.village, work.village) * MINUTE;

/** Drive from the job before it on the same day. Among free machines the shortest drive wins. */
function driveTo(one: Machine | Operator, start: number, work: Work, calendar: Calendar) {
  const before = one.blocks
    .filter((block) => block.to <= start && dayOf(new Date(block.to)) === dayOf(new Date(start)))
    .sort((a, b) => b.to - a.to)[0];
  return before ? drive(before, work, calendar) : 0;
}
