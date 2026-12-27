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
import { addDays, dayOf, DAYS_SHOWN } from '@shared/days.ts';
import { awayInput, rainInput } from '@shared/schemas.ts';
import { DayTrack, HourMarks, TrackLegend } from '../components/DayTrack.tsx';
import { Dialog, SelectBox, TextBox } from '../components/form.tsx';
import { JustBooked, useJustBooked } from '../components/JustBooked.tsx';
import { MovedJobs } from '../components/MovedJobs.tsx';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { Button, Empty, ErrorNote, Facts, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { CalendarBlock, CalendarDay, CalendarMachine, Moved } from '../lib/types.ts';

type Operators = CalendarDay['operators'];

/** One day's work: a row for each tractor and harvester, with its operator, jobs and drives. */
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
      <PageHeader title="Calendar" note="Who goes where and when, with drive time included.">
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
            <DayStrip days={shown.days} chosen={day} onChoose={show} />
            <LostTime shown={shown} />
            <DayView shown={shown} now={calendar.dataUpdatedAt} onOpen={setOpen} />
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

/** Seven days side by side, so rain and busy days show before a day is opened. */
function DayStrip(props: {
  days: CalendarDay['days'];
  chosen: string;
  onChoose: (day: string) => void;
}) {
  const { days, chosen, onChoose } = props;
  const today = dayFromToday();
  return (
    <div className="mb-6">
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {days.map(({ day, jobs, rain }) => (
          <li key={day}>
            <button
              type="button"
              aria-pressed={day === chosen}
              onClick={() => onChoose(day)}
              className={`border-line aria-pressed:border-leaf aria-pressed:ring-leaf h-full w-full rounded-lg border px-1 py-2 leading-snug aria-pressed:ring-1 ${rain ? 'bg-shade' : 'hover:bg-shade'}`}
            >
              <span className="block font-medium">
                {day === today ? 'Today' : `${weekday(day)} ${dayText(day)}`}
              </span>
              <span className="text-soft flex items-center justify-center gap-1 text-sm">
                {rain && <CloudRain className="size-4" aria-hidden />}
                {rain ? 'Rain' : jobs ? count(jobs, 'job') : 'No jobs'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button look="quiet" onClick={() => onChoose(addDays(chosen, -DAYS_SHOWN))}>
          <ChevronLeft className="size-4" aria-hidden /> Earlier
        </Button>
        <Button look="quiet" onClick={() => onChoose(addDays(chosen, DAYS_SHOWN))}>
          Later <ChevronRight className="size-4" aria-hidden />
        </Button>
        <label className="text-soft flex items-center gap-2 sm:ml-auto">
          Another day
          <input
            type="date"
            value={chosen}
            onChange={(event) => onChoose(event.target.value)}
            className="border-line text-ink min-h-11 rounded-lg border bg-white px-3 sm:min-h-10"
          />
        </label>
      </div>
    </div>
  );
}

/** Everything that keeps a machine or operator from working on this day, in one place. */
function LostTime({ shown }: { shown: CalendarDay }) {
  const { day, days, machines, operators } = shown;
  const canChange = day >= dayFromToday();
  const dry = useSave(() => api.post('/calendar/rain-over', { day }));
  const back = useSave((operatorId: number) =>
    api.post('/calendar/operator-back', { operatorId, day }),
  );
  const rain = days.find((one) => one.day === day)?.rain;
  const away = operators.filter((one) => one.blocks.some((block) => block.reason === 'LEAVE'));
  const inRepair = machines.filter((one) =>
    one.blocks.some((block) => block.reason === 'REPAIR' && new Date(block.to) > new Date()),
  );
  const overdue = canChange ? machines.filter((one) => one.overdue) : [];
  if (!rain && !away.length && !inRepair.length && !overdue.length) return null;
  return (
    <ul className="bg-shade mb-6 space-y-1 rounded-lg px-4 py-3">
      {rain && (
        <li className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">Rain. Machines stay in.</span>
          {canChange && (
            <Button look="plain" busy={dry.isPending} onClick={() => dry.mutate(undefined)}>
              Dry from {dayText(day)}
            </Button>
          )}
        </li>
      )}
      {away.map((one) => (
        <li key={one.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="font-medium">{one.name}</span> is away
          </span>
          {canChange && (
            <Button look="plain" busy={back.isPending} onClick={() => back.mutate(one.id)}>
              Back from {dayText(day)}
            </Button>
          )}
        </li>
      ))}
      {inRepair.map((one) => (
        <li key={one.id} className="flex flex-wrap items-center justify-between gap-2">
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
        <li key={one.id} className="flex flex-wrap items-center justify-between gap-2">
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

function DayView(props: {
  shown: CalendarDay;
  now: number;
  onOpen: (block: CalendarBlock) => void;
}) {
  const { shown, now, onOpen } = props;
  const { day, machines } = shown;
  const isNew = useIsNew();
  const driven = machines.filter((machine) => DRIVEN.includes(machine.type as MachineType));
  const jobs = driven.flatMap((machine) =>
    machine.blocks
      .filter((block) => block.reason === 'JOB')
      .map((block) => ({ block, code: machine.code })),
  );
  if (!jobs.length)
    return (
      <Empty title={`No jobs on ${dayText(day)}.`}>
        <p>Every booking shows here as soon as it is made.</p>
      </Empty>
    );
  return (
    <>
      <section className="hidden md:block">
        <div className="mb-2 flex justify-end">
          <TrackLegend />
        </div>
        <div className="grid grid-cols-[10rem_1fr] gap-x-4">
          <div className="col-start-2">
            <HourMarks />
          </div>
        </div>
        <ul className="border-line divide-line divide-y border-y">
          {driven.map((machine) => (
            <MachineRow key={machine.id} {...{ machine, day, now, onOpen }} />
          ))}
        </ul>
      </section>
      <ol className="border-line divide-line divide-y border-y md:hidden">
        {jobs
          .sort((a, b) => a.block.from.localeCompare(b.block.from))
          .map(({ block, code }) => (
            <li key={block.id}>
              <button
                type="button"
                onClick={() => onOpen(block)}
                className="grid w-full grid-cols-[5.5rem_1fr] gap-x-3 py-3 text-left leading-snug"
              >
                <span className="font-medium tabular-nums">{time(block.from)}</span>
                <span>
                  <span className="font-medium">
                    {block.farmer}, {block.village}
                  </span>{' '}
                  {isNew(block) && <Tag tone="good">New</Tag>}
                  <span className="text-soft block">
                    {code}
                    {pulled(block, code)} with {block.operator}
                  </span>
                </span>
              </button>
            </li>
          ))}
      </ol>
    </>
  );
}

/** The jobs booked a moment ago stand out, so the office sees where they went. */
function useIsNew() {
  const tokens = useJustBooked().map((one) => one.token);
  return (block: CalendarBlock) => tokens.includes(block.token_no ?? 0);
}

/** ", SD-2" when the tractor pulls something. */
const pulled = (block: CalendarBlock, code: string) => {
  const others = block.machines.filter((one) => one !== code).join(', ');
  return others && `, ${others}`;
};

/** A tractor or harvester with whoever drives it that day. Each job names the farmer. */
function MachineRow(props: {
  machine: CalendarMachine;
  day: string;
  now: number;
  onOpen: (block: CalendarBlock) => void;
}) {
  const { machine, ...track } = props;
  const isNew = useIsNew();
  const drivers = new Set(machine.blocks.flatMap((block) => block.operator ?? []));
  return (
    <li className="grid grid-cols-[10rem_1fr] items-center gap-x-4 py-1.5">
      <div className="leading-snug">
        <p className="font-medium">{machine.code}</p>
        <p className="text-soft truncate text-sm">{[...drivers].join(', ') || 'Free'}</p>
      </div>
      <DayTrack
        {...track}
        blocks={machine.blocks}
        isNew={isNew}
        detail={(block) => `${block.farmer}${pulled(block, machine.code)}`}
      />
    </li>
  );
}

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
