import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { z } from 'zod';
import { addDays } from '@shared/days.ts';
import { count, day, dayAndTime, phoneNumber, rupees, weekday } from '@shared/format.ts';
import { MACHINE_KINDS, PROBLEMS, type MachineType, type Problem } from '@shared/labels.ts';
import {
  boughtInput,
  breakdownInput,
  partInput,
  readyInput,
  repairInput,
  serviceInput,
} from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { Breakdown, Machine, Moved, Part } from '../lib/types.ts';
import { Choices, Dialog, SelectBox, TextBox } from './form.tsx';
import { MovedJobs } from './MovedJobs.tsx';
import { Button, Empty, ErrorNote, Loaded, Tag } from './ui.tsx';

// Used by the mechanic on the phone and by the office on the Machines page.

export const useMachines = () =>
  useQuery({
    queryKey: ['machines'],
    queryFn: () => api.get<Machine[]>('/upkeep/machines'),
    refetchInterval: 20_000,
  });
export const useParts = () =>
  useQuery({ queryKey: ['parts'], queryFn: () => api.get<Part[]>('/upkeep/parts') });

/** Over its service hours, so nobody can book it. */
export const isOverdue = (one: Machine) => one.active && one.overdue;
const SOON_HOURS = 25;
/** What the service line says, and how loudly. Null for machines without an engine. */
export function serviceNote({ service, overdue }: Machine) {
  if (!service) return null;
  const { hoursLeft, dueOn } = service;
  if (overdue)
    return { tone: 'bad' as const, text: `Service ${Math.round(-hoursLeft)} hours over` };
  if (dueOn) return { tone: 'wait' as const, text: `Service by ${weekday(dueOn)} ${day(dueOn)}` };
  if (hoursLeft <= SOON_HOURS)
    return { tone: 'wait' as const, text: `Service in ${Math.round(hoursLeft)} hours` };
  return { tone: 'calm' as const, text: `Service in ${Math.round(hoursLeft)} hours` };
}

/** Machines that stand still, the longest first. */
export function BrokenList({ machines }: { machines: Machine[] }) {
  const broken = machines
    .filter((one) => one.breakdown)
    .sort((a, b) => a.breakdown!.reported_at.localeCompare(b.breakdown!.reported_at));
  if (!broken.length) return <Empty title="Nothing is broken." />;
  return (
    <ul className="space-y-4">
      {broken.map((one) => (
        <BrokenCard key={one.id} machine={one} breakdown={one.breakdown!} />
      ))}
    </ul>
  );
}

function BrokenCard({ machine, breakdown }: { machine: Machine; breakdown: Breakdown }) {
  const [open, setOpen] = useState<'ready' | 'repaired' | null>(null);
  const overdue = breakdown.ready_on <= dayFromToday();
  return (
    <li className="border-brick rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-semibold">
          {machine.code}, {machine.name}
        </h3>
        <Tag tone={overdue ? 'bad' : 'wait'}>
          {overdue ? 'Was to be ready' : 'Ready'} {weekday(breakdown.ready_on)}{' '}
          {day(breakdown.ready_on)}
        </Tag>
      </div>
      <p className="mt-1 font-medium">{breakdown.problem}</p>
      <p className="text-soft">
        {breakdown.village && `In ${breakdown.village}. `}
        {breakdown.reported_by},{' '}
        <a href={`tel:${breakdown.phone}`} className="tabular-nums hover:underline">
          {phoneNumber(breakdown.phone)}
        </a>
        , {dayAndTime(breakdown.reported_at)}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
        <Button onClick={() => setOpen('repaired')}>Repaired</Button>
        <Button look="plain" onClick={() => setOpen('ready')}>
          Needs more time
        </Button>
      </div>
      {open === 'ready' && (
        <ReadyDialog {...{ machine, breakdown }} onClose={() => setOpen(null)} />
      )}
      {open === 'repaired' && (
        <RepairDialog {...{ machine, breakdown }} onClose={() => setOpen(null)} />
      )}
    </li>
  );
}

interface AboutBreakdown {
  machine: Machine;
  breakdown: Breakdown;
  onClose: () => void;
}

/** Saving shows whose jobs moved, so nobody wonders what the button did. */
function ReadyDialog({ machine, breakdown, onClose }: AboutBreakdown) {
  const { values, set, errors, check } = useForm({
    readyOn: [addDays(breakdown.ready_on, 1), dayFromToday(1)].sort()[1]!,
  });
  const save = useSave((input: object) =>
    api.post<Moved>(`/upkeep/breakdowns/${breakdown.id}/ready-on`, input),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(readyInput);
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={`When is ${machine.code} ready?`} onClose={onClose}>
      {save.data ? (
        <div className="space-y-4">
          <MovedJobs result={save.data} />
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <TextBox
            label="It works again on"
            type="date"
            min={dayFromToday(1)}
            value={values.readyOn}
            onChange={(event) => set('readyOn', event.target.value)}
            error={errors.readyOn}
            hint="Its jobs before this day move by themselves, and each farmer gets a message"
          />
          <ErrorNote error={save.error} />
          <Button type="submit" busy={save.isPending}>
            Save
          </Button>
        </form>
      )}
    </Dialog>
  );
}

type UsedParts = z.output<typeof repairInput>['parts'];

/** Tap plus for each part that was fitted. Only parts of this kind of machine that are in the store. */
function PartsUsed(props: {
  type: MachineType;
  value: UsedParts;
  onChange: (parts: UsedParts) => void;
}) {
  const parts = useParts();
  const { type, value, onChange } = props;
  const used = (id: number) => value.find((one) => one.partId === id)?.quantity ?? 0;
  const change = (id: number, quantity: number) =>
    onChange([
      ...value.filter((one) => one.partId !== id),
      ...(quantity ? [{ partId: id, quantity }] : []),
    ]);
  return (
    <fieldset>
      <legend className="mb-1 font-medium">Parts used from the store</legend>
      <Loaded query={parts} rows={2}>
        {(all) => {
          // An oil or a filter fits both engines.
          const fits = all.filter(
            (part) =>
              part.stock > 0 &&
              (part.machine_type === type ||
                (type === 'HARVESTER' && part.machine_type === 'TRACTOR')),
          );
          if (!fits.length) return <p className="text-soft">No parts for this in the store.</p>;
          return (
            <ul className="border-line divide-line divide-y border-y">
              {fits.map((part) => (
                <li key={part.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span>
                    {part.name}{' '}
                    <span className="text-soft text-sm">
                      {rupees(part.price_paise)}, {part.stock} in store
                    </span>
                  </span>
                  <span className="flex items-center">
                    <Button
                      look="quiet"
                      aria-label={`One less ${part.name}`}
                      disabled={!used(part.id)}
                      onClick={() => change(part.id, used(part.id) - 1)}
                    >
                      <Minus className="size-5" aria-hidden />
                    </Button>
                    <span className="w-6 text-center font-semibold tabular-nums">
                      {used(part.id)}
                    </span>
                    <Button
                      look="quiet"
                      aria-label={`One more ${part.name}`}
                      disabled={used(part.id) >= part.stock}
                      onClick={() => change(part.id, used(part.id) + 1)}
                    >
                      <Plus className="size-5" aria-hidden />
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
    </fieldset>
  );
}

function RepairDialog({ machine, breakdown, onClose }: AboutBreakdown) {
  const { values, set, errors, check } = useForm({ parts: [] as UsedParts, shopRupees: '' });
  const save = useSave(
    (input: object) => api.post(`/upkeep/breakdowns/${breakdown.id}/repaired`, input),
    onClose,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(repairInput, { ...values, shopRupees: values.shopRupees || 0 });
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={`${machine.code} is repaired`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <PartsUsed
          type={machine.type}
          value={values.parts}
          onChange={(parts) => set('parts', parts)}
        />
        <TextBox
          label="Paid to a repair shop, if any"
          inputMode="decimal"
          placeholder="₹"
          value={values.shopRupees}
          onChange={(event) => set('shopRupees', event.target.value)}
          error={errors.shopRupees}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          It works again
        </Button>
      </form>
    </Dialog>
  );
}

/** Engines in the order they need a service. */
export function ServiceList({ machines }: { machines: Machine[] }) {
  const [open, setOpen] = useState<Machine | null>(null);
  const engines = machines
    .filter((one) => one.active && one.service)
    .sort((a, b) => a.service!.hoursLeft - b.service!.hoursLeft);
  return (
    <>
      <ul className="border-line divide-line divide-y border-y">
        {engines.map((one) => {
          const note = serviceNote(one)!;
          return (
            <li
              key={one.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
            >
              <div className="min-w-full flex-1 sm:min-w-0">
                <p className="font-medium">
                  {one.code}, {one.name}
                </p>
                <p className="text-soft text-sm">
                  Meter {one.meter ?? 0}, due at {one.service!.dueAt}
                  {isOverdue(one) && '. No new bookings until it is serviced'}
                </p>
              </div>
              <Tag tone={note.tone}>{note.text}</Tag>
              <Button look={note.tone === 'calm' ? 'quiet' : 'plain'} onClick={() => setOpen(one)}>
                Serviced
              </Button>
            </li>
          );
        })}
      </ul>
      {open && <ServiceDialog machine={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function ServiceDialog({ machine, onClose }: { machine: Machine; onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    meterReading: String(machine.meter ?? ''),
    parts: [] as UsedParts,
    labourRupees: '',
    note: '',
  });
  const save = useSave(
    (input: object) => api.post(`/upkeep/machines/${machine.id}/service`, input),
    onClose,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(serviceInput, { ...values, labourRupees: values.labourRupees || 0 });
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={`Service of ${machine.code}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label="Hour meter now"
          inputMode="decimal"
          value={values.meterReading}
          onChange={(event) => set('meterReading', event.target.value)}
          error={errors.meterReading ?? save.error?.fields.meterReading}
          hint={`The next service is ${machine.service_every_hours} hours after this`}
        />
        <PartsUsed
          type={machine.type}
          value={values.parts}
          onChange={(parts) => set('parts', parts)}
        />
        <TextBox
          label="Labour, if any"
          inputMode="decimal"
          placeholder="₹"
          value={values.labourRupees}
          onChange={(event) => set('labourRupees', event.target.value)}
          error={errors.labourRupees}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save service
        </Button>
      </form>
    </Dialog>
  );
}

/** The store, with what has run low on top. */
export function PartsList() {
  const parts = useParts();
  const [open, setOpen] = useState<Part | 'new' | null>(null);
  return (
    <>
      <Loaded query={parts} rows={4}>
        {(all) => (
          <ul className="border-line divide-line divide-y border-y">
            {[...all]
              .sort((a, b) => b.toBuy - a.toBuy)
              .map((part) => (
                <li key={part.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <div className="min-w-40 flex-1">
                    <p className="font-medium">{part.name}</p>
                    <p className="text-soft text-sm">
                      {part.stock} in store, keep {part.min_stock}. Last price{' '}
                      {rupees(part.price_paise)}
                    </p>
                  </div>
                  {part.toBuy > 0 && <Tag tone="bad">Buy {part.toBuy}</Tag>}
                  <Button look={part.toBuy ? 'plain' : 'quiet'} onClick={() => setOpen(part)}>
                    Bought
                  </Button>
                </li>
              ))}
          </ul>
        )}
      </Loaded>
      <Button look="quiet" className="mt-2" onClick={() => setOpen('new')}>
        <Plus className="size-4" aria-hidden /> New part
      </Button>
      {open === 'new' && <NewPartDialog onClose={() => setOpen(null)} />}
      {open && open !== 'new' && <BoughtDialog part={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BoughtDialog({ part, onClose }: { part: Part; onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    quantity: String(part.toBuy || ''),
    rupees: String(part.price_paise / 100),
  });
  const save = useSave(
    (input: object) => api.post(`/upkeep/parts/${part.id}/bought`, input),
    onClose,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(boughtInput);
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={`Bought: ${part.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid grid-cols-2 items-start gap-4">
          <TextBox
            label="How many"
            inputMode="numeric"
            value={values.quantity}
            onChange={(event) => set('quantity', event.target.value)}
            error={errors.quantity}
          />
          <TextBox
            label="Price of one"
            inputMode="decimal"
            value={values.rupees}
            onChange={(event) => set('rupees', event.target.value)}
            error={errors.rupees}
          />
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Add to the store
        </Button>
      </form>
    </Dialog>
  );
}

function NewPartDialog({ onClose }: { onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    name: '',
    machineType: 'TRACTOR' as MachineType,
    minStock: '2',
    rupees: '',
  });
  const save = useSave((input: object) => api.post('/upkeep/parts', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(partInput);
    if (input) save.mutate(input);
  };
  const box = (key: 'name' | 'minStock' | 'rupees') => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => set(key, event.target.value),
    error: errors[key],
  });
  return (
    <Dialog title="New part" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox label="Name" {...box('name')} />
        <Choices
          label="For which machine?"
          value={values.machineType}
          options={MACHINE_KINDS}
          onChange={(type) => set('machineType', type)}
        />
        <div className="grid grid-cols-2 items-start gap-4">
          <TextBox label="Always keep" inputMode="numeric" {...box('minStock')} />
          <TextBox label="Price of one" inputMode="decimal" {...box('rupees')} />
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save part
        </Button>
      </form>
    </Dialog>
  );
}

/** For a breakdown that reached the office or the mechanic by phone. */
export function ReportDialog({ machines, onClose }: { machines: Machine[]; onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    machineId: '',
    problem: 'ENGINE' as Problem,
    note: '',
  });
  const save = useSave((input: object) => api.post<Moved>('/upkeep/breakdowns', input));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(breakdownInput);
    if (input) save.mutate(input);
  };
  return (
    <Dialog title="Machine broke down" onClose={onClose}>
      {save.data ? (
        <div className="space-y-4">
          <MovedJobs result={save.data} />
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <SelectBox
            label="Which machine?"
            value={values.machineId}
            onChange={(event) => set('machineId', event.target.value)}
            error={errors.machineId}
          >
            <option value="">Choose</option>
            {machines
              .filter((one) => one.active && !one.breakdown)
              .map((one) => (
                <option key={one.id} value={one.id}>
                  {one.code}, {one.name}
                  {one.jobsAhead ? `, ${count(one.jobsAhead, 'job')} to do` : ''}
                </option>
              ))}
          </SelectBox>
          <Choices
            label="What is wrong?"
            value={values.problem}
            options={PROBLEMS}
            onChange={(problem) => set('problem', problem)}
          />
          <TextBox
            label="Note, if any"
            value={values.note}
            onChange={(event) => set('note', event.target.value)}
            error={errors.note}
          />
          <p className="text-soft">
            Its jobs of today move at once, and each farmer gets a message. The mechanic then says
            when it is ready.
          </p>
          <ErrorNote error={save.error} />
          <Button type="submit" busy={save.isPending}>
            Tell the mechanic
          </Button>
        </form>
      )}
    </Dialog>
  );
}
