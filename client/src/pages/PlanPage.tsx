import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, UserMinus } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { acres, count, day as dayText, phoneNumber, time, weekday } from '@shared/format.ts';
import {
  DRIVEN,
  JOB_STATUS,
  MACHINE_TYPES,
  type JobStatus,
  type MachineType,
} from '@shared/labels.ts';
import { addDays, atHour, DAY_STARTS, dayOf, DAYS_SHOWN } from '@shared/plan.ts';
import { planChange } from '@shared/schemas.ts';
import { DayTrack, HourMarks, TrackLegend, whenFree, workLeft } from '../components/DayTrack.tsx';
import { Dialog, SelectBox, TextBox } from '../components/form.tsx';
import {
  Button,
  ButtonLink,
  Empty,
  ErrorNote,
  Facts,
  Loaded,
  PageHeader,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, GIVE_TIMES, useForm, useSave } from '../lib/hooks.ts';
import type { PlanBlock, PlanDay, PlanRow } from '../lib/types.ts';

type Operators = PlanDay['operators'];

/** One day's work: a row for each tractor and harvester, with its operator, jobs and drives. */
export function PlanPage() {
  const [address, setAddress] = useSearchParams();
  const today = dayFromToday();
  const day = address.get('day') || today;
  const [open, setOpen] = useState<PlanBlock | 'rain' | 'away' | null>(null);
  const plan = useQuery({
    queryKey: ['plan', 'day', day],
    queryFn: () => api.get<PlanDay>(`/plan?day=${day}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const show = (next: string) => next && setAddress({ day: next }, { replace: true });
  const close = () => setOpen(null);
  const needTime = plan.data?.needTime ?? 0;
  return (
    <>
      <PageHeader title="Plan" note="Who goes where and when, with drive time included.">
        <Button look="plain" onClick={() => setOpen('rain')}>
          <CloudRain className="size-5" aria-hidden /> Rain
        </Button>
        <Button look="plain" onClick={() => setOpen('away')}>
          <UserMinus className="size-5" aria-hidden /> Operator away
        </Button>
        {needTime > 0 && <ButtonLink to={GIVE_TIMES}>Give {needTime} a time</ButtonLink>}
      </PageHeader>
      <Loaded query={plan} rows={10}>
        {(shown) => (
          <>
            <DayStrip days={shown.days} chosen={day} onChoose={show} />
            <DayView shown={shown} now={plan.dataUpdatedAt} onOpen={setOpen} />
          </>
        )}
      </Loaded>
      {open === 'rain' && <RainDialog day={day < today ? today : day} onClose={close} />}
      {open === 'away' && (
        <AwayDialog
          day={day < today ? today : day}
          operators={plan.data?.operators ?? []}
          onClose={close}
        />
      )}
      {open && typeof open === 'object' && (
        <BlockDialog
          block={open}
          day={day}
          operators={plan.data?.operators ?? []}
          onClose={close}
        />
      )}
    </>
  );
}

/** Seven days side by side, so rain and busy days show before a day is opened. */
function DayStrip(props: {
  days: PlanDay['days'];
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
                {[rain && 'Rain', (jobs > 0 || !rain) && (jobs ? count(jobs, 'job') : 'No jobs')]
                  .filter(Boolean)
                  .join(', ')}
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

function DayView(props: { shown: PlanDay; now: number; onOpen: (block: PlanBlock) => void }) {
  const { shown, now, onOpen } = props;
  const { day, machines, operators } = shown;
  const rain = shown.days.find((one) => one.day === day)?.rain;
  const driven = machines.filter((machine) => DRIVEN.includes(machine.type as MachineType));
  const hasJobs = driven.some((one) => one.blocks.some((block) => block.reason === 'JOB'));
  const groups = [
    ...(Object.entries(MACHINE_TYPES) as [MachineType, string][]).map(([type, title]) => ({
      title,
      isDriven: DRIVEN.includes(type),
      rows: machines.filter((machine) => machine.type === type) as PlanRow[],
    })),
    { title: 'Operators', isDriven: false, rows: operators as PlanRow[] },
  ];
  return (
    <>
      {rain && <RainNote day={day} />}
      <WhoIsFree {...{ day, now, rain, groups, operators, onOpen }} />
      {hasJobs ? (
        <section>
          <div className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <h2>Tractors and harvesters</h2>
            <TrackLegend />
          </div>
          <div className="hidden grid-cols-[10rem_1fr] gap-x-4 md:grid">
            <div className="col-start-2">
              <HourMarks />
            </div>
          </div>
          <ul className="border-line divide-line divide-y border-y">
            {driven.map((machine) => (
              <DrivenRow key={machine.id} {...{ machine, day, now, onOpen }} />
            ))}
          </ul>
        </section>
      ) : (
        <Empty title={`No jobs on ${dayText(day)}.`} />
      )}
      <details className="group mt-6">
        <summary className="text-leaf hover:bg-leaf-light -mx-3 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-5 group-open:rotate-90" aria-hidden />
          When each drill, reaper and operator is free
        </summary>
        <div className="mt-4 space-y-7">
          {groups
            .filter((group) => !group.isDriven)
            .map(({ title, rows }) => (
              <Rows key={title} {...{ title, rows, day, now, onOpen }} />
            ))}
        </div>
      </details>
    </>
  );
}

/** Says in one line which kinds of machine, and how many operators, are free all day. */
function WhoIsFree(props: {
  day: string;
  now: number;
  rain?: boolean;
  groups: { title: string; rows: PlanRow[] }[];
  operators: Operators;
  onOpen: (block: PlanBlock) => void;
}) {
  const { day, now } = props;
  const { from, over } = workLeft(day, now);
  if (over) return null;
  const when = +from > +atHour(day, DAY_STARTS) ? 'free now' : 'free all day';
  const kinds = props.groups.map(({ title, rows }) => ({
    many: title.toLowerCase(),
    one: title.toLowerCase().slice(0, -1),
    free: rows.filter((row) => whenFree(day, now, row.blocks).whole).length,
  }));
  // No machine goes out in the rain, so only who is away still matters.
  const free = kinds.filter((kind) => kind.free && !props.rain);
  const none = kinds.filter((kind) => !kind.free && !props.rain);
  const away = props.operators.flatMap(({ id, name, blocks }) =>
    blocks.filter((block) => block.reason === 'LEAVE').map((block) => ({ id, name, block })),
  );
  return (
    <div className="mb-6 space-y-1">
      {free.length > 0 && (
        <p>
          <span className="font-medium">{when === 'free now' ? 'Free now' : 'Free all day'}:</span>{' '}
          {free.map((kind) => count(kind.free, kind.one, kind.many)).join(', ')}.
        </p>
      )}
      {none.length > 0 && (
        <p className="text-soft">
          No {OR.format(none.map((kind) => kind.one))} is {when}.
        </p>
      )}
      {away.length > 0 && (
        <p>
          <span className="font-medium">Away:</span>{' '}
          {away.map(({ id, name, block }) => (
            <button
              key={id}
              type="button"
              onClick={() => props.onOpen(block)}
              className="text-leaf mr-3 min-h-8 font-medium underline-offset-2 hover:underline"
            >
              {name}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}
const OR = new Intl.ListFormat('en-GB', { type: 'disjunction' });

/** A tractor or harvester with whoever drives it that day. Each job names what is pulled. */
function DrivenRow(props: {
  machine: PlanDay['machines'][number];
  day: string;
  now: number;
  onOpen: (block: PlanBlock) => void;
}) {
  const { machine, day, now, onOpen } = props;
  const drivers = new Set(machine.blocks.flatMap((block) => block.operator ?? []));
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-1.5 md:grid-cols-[10rem_1fr]">
      <div className="leading-snug">
        <p className="font-medium">{machine.code}</p>
        <p className="text-soft text-sm">{[...drivers].join(', ')}</p>
      </div>
      <p className="text-leaf-dark text-sm md:sr-only">{whenFree(day, now, machine.blocks).text}</p>
      <div className="col-span-2 md:col-span-1 md:col-start-2 md:row-start-1">
        <DayTrack
          {...{ day, now, onOpen }}
          blocks={machine.blocks}
          detail={(block) => {
            const pulls =
              block.machines.filter((code) => code !== machine.code).join(', ') ||
              // The row is the tractor already, so "Tractor + Rotavator" needs only its last part.
              (block.rental ?? '').split(' + ').at(-1)!;
            const status = block.status as JobStatus;
            return status === 'PLANNED' ? pulls : `${JOB_STATUS[status]}, ${pulls}`;
          }}
        />
      </div>
    </li>
  );
}

function Rows(props: {
  title: string;
  day: string;
  now: number;
  rows: PlanRow[];
  onOpen: (block: PlanBlock) => void;
}) {
  return (
    <section>
      <div className="grid items-end gap-x-4 md:grid-cols-[10rem_1fr_13rem]">
        <h2>{props.title}</h2>
        <div className="hidden md:block">
          <HourMarks />
        </div>
      </div>
      <ul className="border-line mt-1 border-t pt-1">
        {props.rows.map((row) => {
          const { text } = whenFree(props.day, props.now, row.blocks);
          return (
            <li
              key={row.id}
              className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-1 md:grid-cols-[10rem_1fr_13rem]"
            >
              <p className="truncate font-medium">{'code' in row ? row.code : row.name}</p>
              <div className="order-last col-span-2 md:order-none md:col-span-1">
                <DayTrack
                  day={props.day}
                  now={props.now}
                  blocks={row.blocks}
                  onOpen={props.onOpen}
                />
              </div>
              <p className={text.startsWith('Free') ? 'text-leaf-dark' : 'text-soft'}>{text}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RainNote({ day }: { day: string }) {
  const dry = useSave(() => api.post('/plan/rain-over', { day }));
  return (
    <div className="bg-shade mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
      <p>
        <span className="font-medium">Rain. Machines stay in on {dayText(day)}.</span>{' '}
        <span className="text-soft">Jobs already moved keep their new times.</span>
      </p>
      {day >= dayFromToday() && (
        <Button look="plain" busy={dry.isPending} onClick={() => dry.mutate(undefined)}>
          Dry from {dayText(day)}
        </Button>
      )}
      <ErrorNote error={dry.error} />
    </div>
  );
}

/** Opens the page that shows what a change would do, before anything is saved. */
function useShowChange() {
  const navigate = useNavigate();
  return (change: z.output<typeof planChange>) =>
    navigate(`/plan/change?${new URLSearchParams(change as unknown as Record<string, string>)}`);
}

function RainDialog({ day, onClose }: { day: string; onClose: () => void }) {
  const showChange = useShowChange();
  const { values, set, errors, check } = useForm({
    kind: 'RAIN',
    from: day,
    until: addDays(day, 1),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const change = check(planChange);
    if (change) showChange(change);
  };
  return (
    <Dialog title="Rain has stopped work" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-soft">
          All jobs from the first wet day move together, in the order people asked. You see the new
          times before saving.
        </p>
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
        <Button type="submit">Show new times</Button>
      </form>
    </Dialog>
  );
}

function AwayDialog(props: { day: string; operators: Operators; onClose: () => void }) {
  const showChange = useShowChange();
  const { values, set, errors, check } = useForm({
    kind: 'LEAVE',
    operatorId: '',
    from: props.day,
    to: props.day,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const change = check(planChange);
    if (change) showChange(change);
  };
  return (
    <Dialog title="Operator away" onClose={props.onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-soft">
          Their jobs go to another operator at the same time where possible. You see the changes
          before saving.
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
        <Button type="submit">Show changes</Button>
      </form>
    </Dialog>
  );
}

function BlockDialog(props: {
  block: PlanBlock;
  day: string;
  operators: Operators;
  onClose: () => void;
}) {
  const { block, day, onClose } = props;
  const back = useSave(
    () => api.post('/plan/operator-back', { operatorId: block.operatorId, day }),
    onClose,
  );
  // Shown as the last whole day away or wet, since these always end at midnight.
  const lastDay = dayText(new Date(+new Date(block.to) - 1));
  if (block.reason === 'RAIN')
    return (
      <Dialog title="Rain" onClose={onClose}>
        <p>Machines stay in until the end of {lastDay}.</p>
      </Dialog>
    );
  if (block.reason === 'LEAVE') {
    const name = props.operators.find((operator) => operator.id === block.operatorId)?.name;
    return (
      <Dialog title={`${name} is away`} onClose={onClose}>
        <div className="space-y-4">
          <p>
            From {dayText(block.from)} to {lastDay}.
          </p>
          <ErrorNote error={back.error} />
          {day >= dayFromToday() && (
            <Button look="plain" busy={back.isPending} onClick={() => back.mutate(undefined)}>
              Back at work from {dayText(day)}
            </Button>
          )}
        </div>
      </Dialog>
    );
  }
  const status = block.status as JobStatus;
  const lines: [string, string][] = [
    ['When', `${dayText(dayOf(block.from))}, ${time(block.from)} to ${time(block.to)}`],
    ['Where', `${block.field}, ${block.village}, ${acres(block.acres ?? 0)}`],
    ['Machine', block.machines.join(' and ')],
    ['Operator', block.operator ?? ''],
    ['Drive before', block.driveMinutes ? `${block.driveMinutes} min` : ''],
    ['Phone', phoneNumber(block.phone ?? '')],
    ['Now', JOB_STATUS[status]],
  ];
  return (
    <Dialog title={`${block.rental} for ${block.farmer}`} onClose={onClose}>
      <Facts rows={lines} />
      <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        {status !== 'PLANNED' && (
          <Link to={`/jobs/${block.job_id}`} className="text-leaf font-medium">
            See what was recorded
          </Link>
        )}
        <Link to={`/farmers/${block.farmer_id}`} className="text-leaf font-medium">
          Open {block.farmer}, booking {block.token_no}
        </Link>
      </p>
    </Dialog>
  );
}
