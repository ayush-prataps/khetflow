import { time } from '@shared/format.ts';
import { atHour, DAY_ENDS, DAY_STARTS, freeTimes } from '@shared/plan.ts';
import type { PlanBlock } from '../lib/types.ts';

const HOURS = DAY_ENDS - DAY_STARTS;
const MARKS = [6, 9, 12, 15, 18];
const DRIVE =
  'bg-[repeating-linear-gradient(135deg,var(--color-mustard)_0_2px,var(--color-mustard-light)_2px_6px)]';
const AWAY = { LEAVE: 'Away', RAIN: 'Rain' } as Record<string, string>;

/** Where a moment sits on the bar, from 0 at the start of work to 100 at the end. */
const place = (day: string, at: string | number | Date) =>
  Math.min(
    100,
    Math.max(0, ((+new Date(at) - +atHour(day, DAY_STARTS)) / (HOURS * 3_600_000)) * 100),
  );
const span = (from: number, to: number) => ({ left: `${from}%`, width: `${to - from}%` });

export const TrackLegend = () => (
  <ul className="text-soft flex flex-wrap gap-x-5 gap-y-1 text-sm">
    {[
      ['bg-leaf-light', 'Free'],
      ['bg-leaf', 'Job'],
      [DRIVE, 'Driving there'],
      ['bg-line', 'Away or rain'],
    ].map(([look, label]) => (
      <li key={label} className="flex items-center gap-2">
        <span className={`h-3 w-5 rounded-sm ${look}`} aria-hidden /> {label}
      </li>
    ))}
  </ul>
);

export const HourMarks = () => (
  <div className="text-soft relative h-5 text-sm" aria-hidden>
    {MARKS.map((hour) => (
      <span
        key={hour}
        className="absolute whitespace-nowrap"
        style={{ left: `${((hour - DAY_STARTS) / HOURS) * 100}%` }}
      >
        {hour > 12 ? `${hour - 12} pm` : hour === 12 ? '12 pm' : `${hour} am`}
      </span>
    ))}
  </div>
);

/** One working day of a machine or operator as a bar: free, driving, on a job or away. */
export function DayTrack(props: {
  day: string;
  now: number;
  blocks: PlanBlock[];
  onOpen: (block: PlanBlock) => void;
  /** A second line for each job, which makes the bar taller. */
  detail?: (block: PlanBlock) => string;
}) {
  const { day, blocks, onOpen, detail } = props;
  const now = place(day, props.now);
  return (
    <div className={`bg-leaf-light relative overflow-hidden rounded ${detail ? 'h-12' : 'h-9'}`}>
      {blocks.map((block) => {
        const from = place(day, block.from);
        const to = place(day, block.to);
        const leaves = place(day, +new Date(block.from) - block.driveMinutes * 60_000);
        const label = AWAY[block.reason] ?? block.village ?? '';
        const more = block.reason === 'JOB' && detail?.(block);
        return (
          <div key={block.id}>
            {leaves < from && (
              <div className={`absolute inset-y-0 ${DRIVE}`} style={span(leaves, from)} />
            )}
            <button
              type="button"
              onClick={() => onOpen(block)}
              title={`${label}, ${more ? `${more}, ` : ''}${time(block.from)} to ${time(block.to)}`}
              className={`absolute inset-y-0 border-r border-white px-1.5 text-left text-sm leading-tight -outline-offset-2 ${
                block.reason === 'JOB' ? 'bg-leaf hover:bg-leaf-dark text-white' : 'bg-line'
              }`}
              style={span(from, to)}
            >
              <span className="block truncate">{label}</span>
              {more && <span className="block truncate">{more}</span>}
            </button>
          </div>
        );
      })}
      {now > 0 && now < 100 && (
        <div
          className="bg-brick absolute inset-y-0 w-0.5"
          style={{ left: `${now}%` }}
          aria-hidden
        />
      )}
    </div>
  );
}

/** The part of the working day still ahead: all of it, or what is left if it is today. */
export function workLeft(day: string, now: number) {
  const from = new Date(Math.max(+atHour(day, DAY_STARTS), now));
  const to = atHour(day, DAY_ENDS);
  return { from, to, over: from >= to };
}

/** Says in words when a machine or operator is free, for the rest of the day if it is today. */
export function whenFree(day: string, now: number, blocks: PlanBlock[]) {
  const opens = atHour(day, DAY_STARTS);
  const { from, to: closes, over } = workLeft(day, now);
  if (over) return { text: 'Day is over', whole: false };
  const free = freeTimes(blocks, from, closes);
  if (!free.length) {
    const away = blocks.find((block) => block.reason in AWAY);
    return { text: away ? AWAY[away.reason]! : 'Busy', whole: false };
  }
  if (+free[0]!.from === +from && +free[0]!.to === +closes)
    return { text: from > opens ? 'Free now' : 'Free all day', whole: true };
  const text = free.map((gap) =>
    +gap.to === +closes ? `from ${time(gap.from)}` : `${time(gap.from)} to ${time(gap.to)}`,
  );
  return { text: `Free ${text.join(', ')}`, whole: false };
}
