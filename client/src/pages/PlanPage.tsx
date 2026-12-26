import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, UserMinus } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { acres, day as dayText, phoneNumber, time } from '@shared/format.ts';
import { MACHINE_TYPES, type MachineType } from '@shared/labels.ts';
import { addDays, dayOf } from '@shared/plan.ts';
import { planChange } from '@shared/schemas.ts';
import { DayTrack, HourMarks, TrackLegend, whenFree } from '../components/DayTrack.tsx';
import { Dialog, SelectBox, TextBox } from '../components/form.tsx';
import { Button, ButtonLink, ErrorNote, Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { PlanBlock, PlanDay, PlanRow } from '../lib/types.ts';

type Operators = PlanDay['operators'];

/** Every machine and operator for one day: who is free, who is busy and where. */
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
  const waiting = plan.data?.waiting ?? 0;
  return (
    <>
      <PageHeader title="Plan" note="Who is free, who is busy and where, with drive time included.">
        <Button look="plain" onClick={() => setOpen('rain')}>
          <CloudRain className="size-5" aria-hidden /> Rain
        </Button>
        <Button look="plain" onClick={() => setOpen('away')}>
          <UserMinus className="size-5" aria-hidden /> Operator away
        </Button>
        {waiting > 0 && (
          <ButtonLink to="/plan/change?kind=QUEUE">Plan {waiting} waiting</ButtonLink>
        )}
      </PageHeader>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button look="plain" aria-label="Day before" onClick={() => show(addDays(day, -1))}>
          <ChevronLeft className="size-5" aria-hidden />
        </Button>
        <input
          type="date"
          aria-label="Day"
          value={day}
          onChange={(event) => show(event.target.value)}
          className="border-line min-h-11 rounded-lg border bg-white px-3 sm:min-h-10"
        />
        <Button look="plain" aria-label="Day after" onClick={() => show(addDays(day, 1))}>
          <ChevronRight className="size-5" aria-hidden />
        </Button>
        {day !== today && (
          <Button look="quiet" onClick={() => show(today)}>
            Today
          </Button>
        )}
        <span className="ml-auto">
          <TrackLegend />
        </span>
      </div>
      <Loaded query={plan} rows={10}>
        {(shown) => (
          <>
            {shown.rain && <RainNote day={shown.day} />}
            <div className="space-y-7">
              {(Object.entries(MACHINE_TYPES) as [MachineType, string][]).map(([type, title]) => (
                <Rows
                  key={type}
                  title={title}
                  day={shown.day}
                  now={plan.dataUpdatedAt}
                  rows={shown.machines.filter((machine) => machine.type === type)}
                  onOpen={setOpen}
                />
              ))}
              <Rows
                title="Operators"
                day={shown.day}
                now={plan.dataUpdatedAt}
                rows={shown.operators}
                onOpen={setOpen}
              />
            </div>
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

function Rows(props: {
  title: string;
  day: string;
  now: number;
  rows: PlanRow[];
  onOpen: (block: PlanBlock) => void;
}) {
  const rows = props.rows.map((row) => ({ row, free: whenFree(props.day, props.now, row.blocks) }));
  const whole = rows.filter(({ free }) => free.whole);
  return (
    <section>
      <div className="grid items-end gap-x-4 md:grid-cols-[10rem_1fr_13rem]">
        <h2>{props.title}</h2>
        <div className="hidden md:block">
          <HourMarks />
        </div>
        <p className="text-soft text-sm">
          {whole.length} of {rows.length} {whole[0]?.free.text.toLowerCase() ?? 'free all day'}
        </p>
      </div>
      <ul className="border-line mt-1 border-t pt-1">
        {rows.map(({ row, free }) => (
          <li
            key={row.id}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-1 md:grid-cols-[10rem_1fr_13rem]"
          >
            <p className="truncate font-medium">{'code' in row ? row.code : row.name}</p>
            <div className="order-last col-span-2 md:order-none md:col-span-1">
              <DayTrack day={props.day} now={props.now} blocks={row.blocks} onOpen={props.onOpen} />
            </div>
            <p className={free.text.startsWith('Free') ? 'text-leaf-dark' : 'text-soft'}>
              {free.text}
            </p>
          </li>
        ))}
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
  const lines: [string, string][] = [
    ['When', `${dayText(dayOf(block.from))}, ${time(block.from)} to ${time(block.to)}`],
    ['Where', `${block.field}, ${block.village}, ${acres(block.acres ?? 0)}`],
    ['Machine', block.machines.join(' and ')],
    ['Operator', block.operator ?? ''],
  ];
  if (block.driveMinutes) lines.push(['Drive before', `${block.driveMinutes} min`]);
  return (
    <Dialog title={`${block.rental} for ${block.farmer}`} onClose={onClose}>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-2">
        {lines.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-soft">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <dt className="text-soft">Phone</dt>
        <dd>{phoneNumber(block.phone ?? '')}</dd>
      </dl>
      <p className="mt-4">
        <Link to={`/farmers/${block.farmer_id}`} className="text-leaf font-medium">
          Open {block.farmer}, booking {block.token_no}
        </Link>
      </p>
    </Dialog>
  );
}
