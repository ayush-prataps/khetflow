import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { count, rupees } from '@shared/format.ts';
import { MACHINE_KINDS, MACHINE_TYPES, type MachineType } from '@shared/labels.ts';
import { changeMachineInput, newMachineInput } from '@shared/schemas.ts';
import { Choices, Dialog, TextBox } from '../components/form.tsx';
import { BighaSizes, GroupRates, NormalPrices } from '../components/Prices.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { Button, ErrorNote, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import {
  BrokenList,
  PartsList,
  ReportDialog,
  serviceNote,
  ServiceList,
  useMachines,
} from '../components/Upkeep.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import type { Machine } from '../lib/types.ts';

type Shown = 'machines' | 'service' | 'parts' | 'prices';
const TABS: { id: Shown; name: string }[] = [
  { id: 'machines', name: 'Machines' },
  { id: 'service', name: 'Service' },
  { id: 'parts', name: 'Spare parts' },
  { id: 'prices', name: 'Prices' },
];

/** Is it working, when is its service due, and what has it cost. Only the owner adds or removes. */
export function MachinesPage({ isOwner }: { isOwner: boolean }) {
  const [address, setAddress] = useSearchParams();
  const tab = TABS.find((one) => one.id === address.get('show'))?.id ?? 'machines';
  const machines = useMachines();
  const [open, setOpen] = useState<Machine | 'new' | 'broken' | null>(null);
  const close = () => setOpen(null);
  return (
    <Loaded query={machines}>
      {(all) => {
        const active = all.filter((one) => one.active);
        const broken = active.filter((one) => one.breakdown).length;
        return (
          <>
            <PageHeader
              title="Machines"
              note={`${active.length - broken} of ${count(active.length, 'machine')} working`}
            >
              <Button look="plain" onClick={() => setOpen('broken')}>
                Machine broke down
              </Button>
              {isOwner && (
                <Button look="plain" onClick={() => setOpen('new')}>
                  <Plus className="size-4" aria-hidden /> Add machine
                </Button>
              )}
            </PageHeader>
            <Tabs
              label="Show"
              tabs={TABS}
              value={tab}
              onChange={(id) => setAddress({ show: id }, { replace: true })}
            />
            <div className="pt-4">
              {tab === 'machines' && (
                <div className="space-y-8">
                  {broken > 0 && <BrokenList machines={active} />}
                  <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
                    {(Object.entries(MACHINE_TYPES) as [MachineType, string][]).map(
                      ([type, title]) => (
                        <Kind
                          key={type}
                          title={title}
                          machines={all.filter((one) => one.type === type)}
                          onChange={isOwner ? setOpen : undefined}
                        />
                      ),
                    )}
                  </div>
                </div>
              )}
              {tab === 'service' && <ServiceList machines={active} />}
              {tab === 'parts' && <PartsList />}
              {tab === 'prices' && (
                <>
                  <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
                    <NormalPrices />
                    <BighaSizes />
                  </div>
                  <GroupRates />
                </>
              )}
            </div>
            {open === 'broken' && <ReportDialog machines={active} onClose={close} />}
            {open === 'new' && <NewMachineDialog onClose={close} />}
            {open && typeof open === 'object' && <ChangeDialog machine={open} onClose={close} />}
          </>
        );
      }}
    </Loaded>
  );
}

const Kind = (props: {
  title: string;
  machines: Machine[];
  onChange?: (machine: Machine) => void;
}) => (
  <section>
    <h2>{props.title}</h2>
    <ul className="border-line divide-line mt-2 divide-y border-t">
      {props.machines.map((one) => {
        const service = serviceNote(one);
        return (
          <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <div className="min-w-48 flex-1">
              <p>
                <span className="font-medium">{one.code}</span>{' '}
                <span className="text-soft">{one.name}</span>
              </p>
              <p className="text-soft text-sm">
                {one.jobsAhead ? `${count(one.jobsAhead, 'job')} to do` : 'No jobs'}
                {one.spent_paise > 0 && `, ${rupees(one.spent_paise)} spent on upkeep`}
              </p>
            </div>
            {!one.active ? (
              <Tag>Removed</Tag>
            ) : one.breakdown ? (
              <Tag tone="bad">In repair</Tag>
            ) : (
              service && service.tone !== 'calm' && <Tag tone={service.tone}>{service.text}</Tag>
            )}
            {props.onChange && (
              <Button look="quiet" onClick={() => props.onChange!(one)}>
                Change
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  </section>
);

function NewMachineDialog({ onClose }: { onClose: () => void }) {
  const { values, set, errors, check } = useForm({ type: 'TRACTOR' as MachineType, name: '' });
  const save = useSave((input: object) => api.post('/machines', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(newMachineInput);
    if (input) save.mutate(input);
  };
  return (
    <Dialog title="Add machine" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Choices
          label="Kind"
          value={values.type}
          options={MACHINE_KINDS}
          onChange={(type) => set('type', type)}
        />
        <TextBox
          label="Make and model"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
          hint="It gets the next free number by itself, and can be booked at once"
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Add machine
        </Button>
      </form>
    </Dialog>
  );
}

function ChangeDialog({ machine, onClose }: { machine: Machine; onClose: () => void }) {
  const { values, set, errors, check } = useForm({ name: machine.name });
  const rename = useSave((input: object) => api.put(`/machines/${machine.id}`, input), onClose);
  const active = useSave(
    () =>
      machine.active
        ? api.delete(`/machines/${machine.id}`)
        : api.post(`/machines/${machine.id}/bring-back`),
    onClose,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(changeMachineInput);
    if (input) rename.mutate(input);
  };
  return (
    <Dialog title={`Change ${machine.code}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label="Make and model"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
        />
        <ErrorNote error={rename.error ?? active.error} />
        <div className="flex flex-wrap justify-between gap-2">
          <Button type="submit" busy={rename.isPending}>
            Save
          </Button>
          <Button look="plain" busy={active.isPending} onClick={() => active.mutate(undefined)}>
            {machine.active ? 'Remove this machine' : 'Bring it back'}
          </Button>
        </div>
        {machine.active && (
          <p className="text-soft text-sm">
            A removed machine gets no new jobs. Its past jobs and bills stay.
          </p>
        )}
      </form>
    </Dialog>
  );
}
