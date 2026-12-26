import { time } from '@shared/format.ts';
import { atHour, DAY_ENDS, DAY_STARTS } from '@shared/days.ts';
import type { CalendarBlock } from '../lib/types.ts';

const HOURS = DAY_ENDS - DAY_STARTS;
const MARKS = [6, 9, 12, 15, 18];
const DRIVE =
  'bg-[repeating-linear-gradient(135deg,var(--color-mustard)_0_2px,var(--color-mustard-light)_2px_6px)]';
const NEW = 'bg-mustard-light text-ink ring-2 ring-mustard ring-inset';
export const LOST: Record<string, string> = { LEAVE: 'Away', RAIN: 'Rain', REPAIR: 'In repair' };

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
      [NEW, 'Just booked'],
      [DRIVE, 'Driving there'],
      ['bg-line', 'Rain or repair'],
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

/** One working day of a machine as a bar: free, driving, on a job, or standing still. */
export function DayTrack(props: {
  day: string;
  now: number;
  blocks: CalendarBlock[];
  onOpen: (block: CalendarBlock) => void;
  isNew: (block: CalendarBlock) => boolean;
  /** The second line of each job. */
  detail: (block: CalendarBlock) => string;
}) {
  const { day, blocks, onOpen, isNew, detail } = props;
  const now = place(day, props.now);
  return (
    <div className="bg-leaf-light relative h-12 overflow-hidden rounded">
      {blocks.map((block) => {
        const from = place(day, block.from);
        const to = place(day, block.to);
        const leaves = place(day, +new Date(block.from) - block.driveMinutes * 60_000);
        const isJob = block.reason === 'JOB';
        const look = `absolute inset-y-0 border-r border-white px-1.5 py-1 text-left text-sm leading-tight ${!isJob ? 'bg-line' : isNew(block) ? `${NEW} -outline-offset-2` : 'bg-leaf hover:bg-leaf-dark text-white -outline-offset-2'}`;
        if (!isJob)
          return (
            <div key={block.id} className={look} style={span(from, to)}>
              {LOST[block.reason]}
            </div>
          );
        const more = detail(block);
        return (
          <div key={block.id}>
            {leaves < from && (
              <div className={`absolute inset-y-0 ${DRIVE}`} style={span(leaves, from)} />
            )}
            <button
              type="button"
              onClick={() => onOpen(block)}
              title={`${block.village}, ${more}, ${time(block.from)} to ${time(block.to)}`}
              className={look}
              style={span(from, to)}
            >
              <span className="block truncate">{block.village}</span>
              <span className="block truncate">{more}</span>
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
