import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, UserMinus } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { acres, count, day as dayText, phoneNumber, time, weekday } from '@shared/format.ts';
import {
  DRIVEN,
  JOB_STATUS,
  MACHINE_KINDS,
  type JobStatus,
  type MachineType,
} from '@shared/labels.ts';
import { addDays, atHour, CALENDAR_DAYS, dayOf } from '@shared/days.ts';
import { awayInput, rainInput } from '@shared/schemas.ts';
import { Dialog, SelectBox, TextBox } from '../components/form.tsx';
import { JustBooked, useJustBooked } from '../components/JustBooked.tsx';
import { MovedJobs } from '../components/MovedJobs.tsx';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { Button, Empty, ErrorNote, Facts, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { CalendarBlock, CalendarDay, Moved } from '../lib/types.ts';

type Operators = CalendarDay['operators'];

/** Three days side by side, time running down. One card for each job, whichever machine does it. */
export function CalendarPage() {
  const [address, setAddress] = useSearchParams();
  const today = dayFromToday();
  const day = address.get('day') || today;
  const [open, setOpen] = useState<CalendarBlock | 'rain' | 'away' | null>(null);
  const calendar = useQuery({
    queryKey: ['calendar', day],
    queryFn: () => api.get<CalendarDay>(`/calendar?day=${day}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  // The note about a new booking stays while looking at other days.
  const { state } = useLocation();
  const show = (next: string) => next && setAddress({ day: next }, { replace: true, state });
  const close = () => setOpen(null);
  const from = day < today ? today : day;
  return (
    <>
      <PageHeader title="Calendar" note="Who goes where and when, three days at a time.">
        <Button look="plain" onClick={() => setOpen('rain')}>
          <CloudRain className="size-5" aria-hidden /> Rain
        </Button>
        <Button look="plain" onClick={() => setOpen('away')}>
          <UserMinus className="size-5" aria-hidden /> Operator away
        </Button>
      </PageHeader>
      <JustBooked />
      <Loaded query={calendar} rows={10}>
        {(shown) => (
          <>
            <LostTime shown={shown} />
            <ThreeDays shown={shown} chosen={day} onChoose={show} onOpen={setOpen} />
          </>
        )}
      </Loaded>
      {open === 'rain' && (
        <RainDialog day={from} days={calendar.data?.days ?? []} onClose={close} />
      )}
      {open === 'away' && (
        <AwayDialog day={from} operators={calendar.data?.operators ?? []} onClose={close} />
      )}
      {open && typeof open === 'object' && <JobDialog block={open} onClose={close} />}
    </>
  );
}

const dayName = (day: string) =>
  day === dayFromToday() ? 'Today' : `${weekday(day)} ${dayText(day)}`;

/** Everything that keeps a machine or operator from working in these days, in one place. */
function LostTime({ shown }: { shown: CalendarDay }) {
  const { machines, operators } = shown;
  const today = dayFromToday();
  const dry = useSave((day: string) => api.post('/calendar/rain-over', { day }));
  const back = useSave((input: { operatorId: number; day: string }) =>
    api.post('/calendar/operator-back', input),
  );
  const wet = shown.days.slice(0, CALENDAR_DAYS).filter((one) => one.rain);
  /** The first day on screen that someone or something is missing. */
  const firstDay = (blocks: CalendarBlock[], reason: string) => {
    const block = blocks.find((one) => one.reason === reason && new Date(one.to) > new Date());
    return block && [dayOf(block.from), shown.day, today].sort().at(-1)!;
  };
  const away = operators.flatMap((one) => {
    const day = firstDay(one.blocks, 'LEAVE');
    return day ? [{ ...one, day }] : [];
  });
  const inRepair = machines.filter((one) => firstDay(one.blocks, 'REPAIR'));
  const overdue = machines.filter((one) => one.overdue);
  if (!wet.length && !away.length && !inRepair.length && !overdue.length) return null;
  const row = 'flex flex-wrap items-center justify-between gap-2';
  return (
    <ul className="bg-shade mb-5 space-y-1 rounded-lg px-4 py-3">
      {wet.map(({ day }) => (
        <li key={day} className={row}>
          <span>
            <span className="font-medium">{dayName(day)}: rain.</span> Machines stay in
          </span>
          {day >= today && (
            <Button look="plain" busy={dry.isPending} onClick={() => dry.mutate(day)}>
              Dry from {dayText(day)}
            </Button>
          )}
        </li>
      ))}
      {away.map((one) => (
        <li key={one.id} className={row}>
          <span>
            <span className="font-medium">{one.name}</span> is away
          </span>
          <Button
            look="plain"
            busy={back.isPending}
            onClick={() => back.mutate({ operatorId: one.id, day: one.day })}
          >
            Back from {dayText(one.day)}
          </Button>
        </li>
      ))}
      {inRepair.map((one) => (
        <li key={one.id} className={row}>
          <span>
            <span className="font-medium">{one.code}</span> (
            {MACHINE_KINDS[one.type as MachineType].toLowerCase()}) is in repair
          </span>
          <Link to="/machines" className="text-leaf min-h-8 font-medium">
            See the machine
          </Link>
        </li>
      ))}
      {overdue.map((one) => (
        <li key={one.id} className={row}>
          <span>
            <span className="font-medium">{one.code}</span> (
            {MACHINE_KINDS[one.type as MachineType].toLowerCase()}) needs its service. No new
            bookings until then
          </span>
          <Link to="/machines?show=service" className="text-leaf min-h-8 font-medium">
            See the service
          </Link>
        </li>
      ))}
      <ErrorNote error={dry.error ?? back.error} />
    </ul>
  );
}

const hourOf = (at: string) => Math.floor((+new Date(at) - +atHour(dayOf(at), 0)) / 3_600_000);
/** More jobs than this at one hour are folded, so a busy morning does not fill the screen. */
const SHOWN_AT_ONCE = 5;

function ThreeDays(props: {
  shown: CalendarDay;
  chosen: string;
  onChoose: (day: string) => void;
  onOpen: (block: CalendarBlock) => void;
}) {
  const { shown, chosen, onChoose, onOpen } = props;
  const [kind, setKind] = useState('');
  const days = shown.days.slice(0, CALENDAR_DAYS);
  // Each job once. The machine that is driven holds it, whatever it pulls.
  const all = shown.machines
    .filter((machine) => DRIVEN.includes(machine.type as MachineType))
    .flatMap((machine) => machine.blocks.filter((block) => block.reason === 'JOB'))
    .sort((a, b) => a.from.localeCompare(b.from));
  const kinds = [...new Set(all.map((job) => job.rental!))].sort();
  const jobs = kinds.includes(kind) ? all.filter((job) => job.rental === kind) : all;
  const hours = [...new Set(jobs.map((job) => hourOf(job.from)))].sort((a, b) => a - b);
  const jobsAt = (day: string, hour?: number) =>
    jobs.filter(
      (job) => dayOf(job.from) === day && (hour === undefined || hourOf(job.from) === hour),
    );
  const heading = (day: string, rain: boolean) => (
    <>
      <span className="text-lg font-semibold">{dayName(day)}</span>{' '}
      <span className="text-soft">
        {rain ? 'Rain' : jobsAt(day).length ? count(jobsAt(day).length, 'job') : 'No jobs'}
      </span>
    </>
  );
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button look="plain" onClick={() => onChoose(addDays(chosen, -CALENDAR_DAYS))}>
          <ChevronLeft className="size-4" aria-hidden /> Earlier
        </Button>
        <Button look="plain" onClick={() => onChoose(dayFromToday())}>
          Today
        </Button>
        <Button look="plain" onClick={() => onChoose(addDays(chosen, CALENDAR_DAYS))}>
          Later <ChevronRight className="size-4" aria-hidden />
        </Button>
        <input
          type="date"
          aria-label="Another day"
          value={chosen}
          onChange={(event) => onChoose(event.target.value)}
          className="border-line text-ink min-h-11 rounded-lg border bg-white px-3 sm:min-h-10"
        />
        <select
          aria-label="Kind of work"
          value={kinds.includes(kind) ? kind : ''}
          onChange={(event) => setKind(event.target.value)}
          className="border-line text-ink min-h-11 rounded-lg border bg-white px-3 sm:ml-auto sm:min-h-10"
        >
          <option value="">All work</option>
          {kinds.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      {!jobs.length ? (
        <Empty title="No jobs on these days.">
          <p>Every booking shows here as soon as it is made.</p>
        </Empty>
      ) : (
        <>
          <table className="hidden w-full table-fixed border-collapse md:table">
            <thead>
              <tr className="border-line border-b">
                <th className="w-16" aria-label="Time" />
                {days.map(({ day, rain }) => (
                  <th key={day} scope="col" className="px-2 py-2 text-left font-normal">
                    {heading(day, rain)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hours.map((hour) => (
                <tr key={hour} className="border-line border-b align-top">
                  <th scope="row" className="text-soft py-3 text-left font-normal">
                    {hour % 12 || 12} {hour < 12 ? 'am' : 'pm'}
                  </th>
                  {days.map(({ day, rain }) => (
                    <td
                      key={day}
                      className={`border-line border-l px-2 py-2 ${rain ? 'bg-shade' : ''}`}
                    >
                      <JobCards key={kind} jobs={jobsAt(day, hour)} onOpen={onOpen} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="space-y-6 md:hidden">
            {days.map(({ day, rain }) => (
              <section key={day}>
                <h2 className="mb-2">{heading(day, rain)}</h2>
                <JobCards key={kind} jobs={jobsAt(day)} onOpen={onOpen} />
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Who and where first, because that is what a caller asks about. The machine is one tap away. */
function JobCards(props: { jobs: CalendarBlock[]; onOpen: (block: CalendarBlock) => void }) {
  const { jobs, onOpen } = props;
  const justBooked = useJustBooked().map((one) => one.token);
  const isNew = (job: CalendarBlock) => justBooked.includes(job.token_no ?? 0);
  const [all, setAll] = useState(false);
  // One hidden job would take as much room as the button that shows it.
  const folded = !all && jobs.length > SHOWN_AT_ONCE + 1;
  const shown = folded ? jobs.filter((job, i) => i < SHOWN_AT_ONCE || isNew(job)) : jobs;
  return (
    <ul className="space-y-1.5">
      {shown.map((job) => (
        <li key={job.id}>
          <button
            type="button"
            onClick={() => onOpen(job)}
            className={`w-full rounded-lg border-l-4 px-3 py-1.5 text-left leading-snug ${LOOK[isNew(job) ? 'NEW' : (job.status as JobStatus)] ?? LOOK.PLANNED}`}
          >
            <span className="flex justify-between gap-2">
              <span className="truncate font-medium">{job.farmer}</span>
              {isNew(job) ? (
                <Tag tone="good">New</Tag>
              ) : (
                job.status !== 'PLANNED' && <Tag>{JOB_STATUS[job.status as JobStatus]}</Tag>
              )}
            </span>
            <span className="text-soft block truncate text-sm">
              {time(job.from)}, {job.village}, {job.rental}
            </span>
          </button>
        </li>
      ))}
      {folded && (
        <li>
          <Button look="quiet" onClick={() => setAll(true)}>
            Show {jobs.length - shown.length} more
          </Button>
        </li>
      )}
    </ul>
  );
}
const LOOK: Partial<Record<JobStatus | 'NEW', string>> = {
  PLANNED: 'border-leaf bg-leaf-light hover:bg-leaf-light/60',
  STARTED: 'border-mustard bg-mustard-light',
  HELD: 'border-line bg-shade',
  DONE: 'border-line bg-shade',
  NEW: 'border-leaf bg-leaf-light ring-leaf ring-2',
};

/** The dialog stays open after saving, to show who moved and where to. */
function CloseDays(props: {
  title: string;
  result?: Moved;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
  children: React.ReactNode;
}) {
  const { title, result, onClose, onSubmit, children } = props;
  return (
    <Dialog title={title} onClose={onClose}>
      {result ? (
        <div className="space-y-5">
          <MovedJobs result={result} />
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {children}
        </form>
      )}
    </Dialog>
  );
}
const WHAT_HAPPENS =
  'Each job moves to the next free time within 7 days and its farmer gets a message. If all 7 days are full, the booking is cancelled and the farmer is told. Nobody else is moved.';

function RainDialog(props: { day: string; days: CalendarDay['days']; onClose: () => void }) {
  const { day, days, onClose } = props;
  const { values, set, errors, check } = useForm({ from: day, until: addDays(day, 1) });
  const save = useSave((input: object) => api.post<Moved>('/calendar/rain', input));
  const jobs = days
    .filter((one) => one.day >= values.from && one.day < values.until)
    .reduce((sum, one) => sum + one.jobs - one.working - one.finished, 0);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(rainInput);
    if (input) save.mutate(input);
  };
  return (
    <CloseDays title="Rain" result={save.data} onClose={onClose} onSubmit={submit}>
      <p className="text-soft">{WHAT_HAPPENS}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextBox
          label="First wet day"
          type="date"
          min={dayFromToday()}
          value={values.from}
          onChange={(event) => set('from', event.target.value)}
          error={errors.from}
        />
        <TextBox
          label="Work starts again on"
          type="date"
          min={values.from}
          value={values.until}
          onChange={(event) => set('until', event.target.value)}
          error={errors.until}
        />
      </div>
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending}>
        {jobs > 0 ? `Move ${count(jobs, 'job')}` : 'Save rain'}
      </Button>
    </CloseDays>
  );
}

function AwayDialog(props: { day: string; operators: Operators; onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    operatorId: '',
    from: props.day,
    to: props.day,
  });
  const save = useSave((input: object) => api.post<Moved>('/calendar/operator-away', input));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(awayInput);
    if (input) save.mutate(input);
  };
  return (
    <CloseDays title="Operator away" result={save.data} onClose={props.onClose} onSubmit={submit}>
      <p className="text-soft">
        First, another free operator takes over at the same time. {WHAT_HAPPENS}
      </p>
      <SelectBox
        label="Operator"
        value={values.operatorId}
        onChange={(event) => set('operatorId', event.target.value)}
        error={errors.operatorId}
      >
        <option value="">Choose</option>
        {props.operators.map((operator) => (
          <option key={operator.id} value={operator.id}>
            {operator.name}
          </option>
        ))}
      </SelectBox>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextBox
          label="First day away"
          type="date"
          min={dayFromToday()}
          value={values.from}
          onChange={(event) => set('from', event.target.value)}
          error={errors.from}
        />
        <TextBox
          label="Last day away"
          type="date"
          min={values.from}
          value={values.to}
          onChange={(event) => set('to', event.target.value)}
          error={errors.to}
        />
      </div>
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending}>
        Save and move the jobs
      </Button>
    </CloseDays>
  );
}

function JobDialog({ block, onClose }: { block: CalendarBlock; onClose: () => void }) {
  const [cancelling, setCancelling] = useState(false);
  const status = block.status as JobStatus;
  if (cancelling)
    return (
      <ReasonDialog
        title={`Cancel the booking of ${block.farmer}?`}
        note="The time becomes free for the next caller. The reason is kept."
        examples={['Farmer does not need it', 'Field is not ready', 'Hired from someone else']}
        action="Cancel booking"
        save={(reason) => api.post(`/bookings/${block.booking_id}/cancel`, { reason })}
        onClose={onClose}
      />
    );
  return (
    <Dialog title={`${block.rental} for ${block.farmer}`} onClose={onClose}>
      <Facts
        rows={[
          ['When', `${dayText(dayOf(block.from))}, ${time(block.from)} to ${time(block.to)}`],
          ['Where', `${block.field}, ${block.village}, ${acres(block.acres ?? 0)}`],
          ['Machine', block.machines.join(' and ')],
          ['Operator', block.operator],
          ['Drive before', block.driveMinutes ? `${block.driveMinutes} min` : ''],
          ['Phone', phoneNumber(block.phone ?? '')],
          ['Booking', block.token_no],
          ['Now', <Tag key="now">{JOB_STATUS[status]}</Tag>],
        ]}
      />
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        {status !== 'PLANNED' && (
          <Link to={`/jobs/${block.job_id}`} className="text-leaf font-medium">
            See what was recorded
          </Link>
        )}
        <Link to={`/farmers/${block.farmer_id}`} className="text-leaf font-medium">
          Open {block.farmer}
        </Link>
        {status === 'PLANNED' && (
          <Button look="quiet" onClick={() => setCancelling(true)}>
            Cancel booking
          </Button>
        )}
      </div>
    </Dialog>
  );
}
