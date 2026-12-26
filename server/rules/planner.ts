// Finds a time for each piece of work. No database here: calendar in, plan out.
import type { MachineType } from '@shared/labels.ts';
import { addDays, atHour, DAY_ENDS, DAY_STARTS, dayOf } from '@shared/plan.ts';

const MINUTE = 60_000;
const SEARCH_DAYS = 30;

export interface Work {
  bookingId: number;
  village: number;
  minutes: number;
  needs: MachineType[];
  /** Never before this moment: the day the farmer wants, or the time already promised. */
  earliest: Date;
  /** Tried first, so a farmer keeps the promised time whenever another operator can take over. */
  keepTime?: Date;
  /** Machines holding this job now. They are chosen again if they are free. */
  keepMachines?: number[];
}

export interface Block {
  from: number;
  to: number;
  /** Where the job is. Rain and leave have no place, so no drive time. */
  village: number | null;
}
export interface Machine {
  id: number;
  type: MachineType;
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
 * Takes the work in the order given, which is the queue: whoever asked first picks first.
 * Each piece gets the earliest time when every machine it needs and an operator are free,
 * with time to drive there and on to the next job.
 */
export function planWork(queue: Work[], calendar: Calendar): Map<number, Place | null> {
  const plan = new Map<number, Place | null>();
  for (const work of queue) {
    const place = findPlace(work, calendar);
    plan.set(work.bookingId, place);
    if (!place) continue;
    const block = { from: +place.start, to: +place.end, village: work.village };
    for (const machine of calendar.machines)
      if (place.machineIds.includes(machine.id)) machine.blocks.push(block);
    calendar.operators.find((operator) => operator.id === place.operatorId)!.blocks.push(block);
  }
  return plan;
}

function findPlace(work: Work, calendar: Calendar): Place | null {
  const length = work.minutes * MINUTE;
  const kept = work.keepTime && placeAt(+work.keepTime, work, calendar);
  if (kept) return kept;

  const useful = [
    ...calendar.machines.filter((machine) => work.needs.includes(machine.type)),
    ...calendar.operators,
  ];
  // A machine or operator becomes free only when a block ends, so no other times need trying.
  const freedAt = [
    ...new Set(
      useful.flatMap(({ blocks }) =>
        blocks.map((block) => block.to + drive(block, work, calendar)),
      ),
    ),
  ].sort((a, b) => a - b);
  const firstDay = dayOf(work.earliest);
  for (let i = 0; i < SEARCH_DAYS; i++) {
    const day = addDays(firstDay, i);
    const opens = Math.max(+atHour(day, DAY_STARTS), +work.earliest);
    const lastStart = +atHour(day, DAY_ENDS) - length;
    for (const start of [opens, ...freedAt.filter((at) => at > opens)]) {
      if (start > lastStart) break;
      const place = placeAt(start, work, calendar);
      if (place) return place;
    }
  }
  return null;
}

/** The machines and operator for one exact time, or null if any of them is missing. */
function placeAt(start: number, work: Work, calendar: Calendar): Place | null {
  const end = start + work.minutes * MINUTE;
  const free = <One extends Machine | Operator>(list: One[]) =>
    list
      .filter(({ blocks }) =>
        blocks.every((block) => {
          const gap = drive(block, work, calendar);
          return block.to + gap <= start || end + gap <= block.from;
        }),
      )
      .sort((a, b) => driveTo(a, start, work, calendar) - driveTo(b, start, work, calendar));
  const machineIds: number[] = [];
  for (const type of work.needs) {
    const choices = free(calendar.machines.filter((machine) => machine.type === type));
    const machine = choices.find(({ id }) => work.keepMachines?.includes(id)) ?? choices[0];
    if (!machine) return null;
    machineIds.push(machine.id);
  }
  const [operator] = free(calendar.operators);
  if (!operator) return null;
  return { start: new Date(start), end: new Date(end), machineIds, operatorId: operator.id };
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
