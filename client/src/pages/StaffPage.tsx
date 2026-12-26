import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { UserPlus } from 'lucide-react';
import { count, phoneNumber } from '@shared/format.ts';
import { changeStaffInput, newStaffInput } from '@shared/schemas.ts';
import { Choices, Dialog, PasswordBox, PhoneBox, TextBox } from '../components/form.tsx';
import { Button, ButtonLink, Empty, ErrorNote, Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import type { StaffMember } from '../lib/types.ts';

const JOBS = { MANAGER: 'Manager', OPERATOR: 'Operator', MECHANIC: 'Mechanic' };
type Job = keyof typeof JOBS;
const SECTIONS: [Job, string][] = [
  ['MANAGER', 'Managers'],
  ['OPERATOR', 'Operators'],
  ['MECHANIC', 'Mechanics'],
];

/** The owner's list of everyone who can log in. */
export function StaffPage() {
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffMember[]>('/staff') });
  const [open, setOpen] = useState<{ person?: StaffMember; to: 'save' | 'remove' } | null>(null);
  const close = () => setOpen(null);
  const working = staff.data?.filter((person) => person.active);
  return (
    <>
      <PageHeader title="Staff" note={working && count(working.length, 'person', 'people')}>
        <Button onClick={() => setOpen({ to: 'save' })}>
          <UserPlus className="size-5" aria-hidden /> Add staff
        </Button>
      </PageHeader>
      <Loaded query={staff} rows={8}>
        {(people) => {
          const removed = people.filter((person) => !person.active);
          return (
            <div className="space-y-8">
              {!working?.length && (
                <Empty title="No staff yet.">Add a manager, an operator or a mechanic.</Empty>
              )}
              {SECTIONS.map(([role, title]) => (
                <Section
                  key={role}
                  title={title}
                  people={working?.filter((person) => person.role === role) ?? []}
                >
                  {(person) => (
                    <>
                      <Button look="quiet" onClick={() => setOpen({ person, to: 'save' })}>
                        Change
                      </Button>
                      <Button look="quiet" onClick={() => setOpen({ person, to: 'remove' })}>
                        Remove
                      </Button>
                    </>
                  )}
                </Section>
              ))}
              <Section title="Removed" note="They cannot log in or be given jobs." people={removed}>
                {(person) => <BringBack person={person} />}
              </Section>
            </div>
          );
        }}
      </Loaded>
      {open?.to === 'save' && <StaffDialog person={open.person} onClose={close} />}
      {open?.to === 'remove' && open.person && (
        <RemoveDialog person={open.person} onClose={close} />
      )}
    </>
  );
}

function Section(props: {
  title: string;
  note?: string;
  people: StaffMember[];
  children: (person: StaffMember) => ReactNode;
}) {
  if (!props.people.length) return null;
  return (
    <section>
      <h2>{props.title}</h2>
      {props.note && <p className="text-soft">{props.note}</p>}
      <ul className="border-line divide-line mt-2 divide-y border-y">
        {props.people.map((person) => (
          <li
            key={person.id}
            className="flex flex-wrap items-center justify-between gap-x-4 py-2 sm:grid sm:grid-cols-[1.2fr_1fr_auto]"
          >
            <span className="font-medium">{person.name}</span>
            <span className="text-soft tabular-nums">{phoneNumber(person.phone)}</span>
            <span className="-ml-4 flex basis-full sm:-mr-4 sm:ml-0">{props.children(person)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StaffDialog({ person, onClose }: { person?: StaffMember; onClose: () => void }) {
  const { values, set, errors, setErrors, check } = useForm({
    name: person?.name ?? '',
    phone: person?.phone ?? '',
    role: (person?.role ?? null) as Job | null,
    password: '',
  });
  const save = useSave(
    (input: object) => (person ? api.put(`/staff/${person.id}`, input) : api.post('/staff', input)),
    onClose,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(person ? changeStaffInput : newStaffInput);
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <Dialog title={person ? `Change ${person.name}` : 'Add staff'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label="Name"
          autoComplete="off"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
        />
        <PhoneBox
          hint="They log in with this number."
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={errors.phone}
        />
        <Choices
          label="What do they do?"
          value={values.role}
          options={JOBS}
          onChange={(role) => set('role', role)}
          error={errors.role}
        />
        <PasswordBox
          label={person ? 'New password' : 'Password'}
          autoComplete="new-password"
          hint={
            person
              ? 'Leave empty to keep the old one. A new one logs them out everywhere.'
              : 'At least 8 letters or numbers. Tell it to them yourself.'
          }
          value={values.password}
          onChange={(event) => set('password', event.target.value)}
          error={errors.password}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          {person ? 'Save changes' : 'Add to staff'}
        </Button>
      </form>
    </Dialog>
  );
}

function RemoveDialog({ person, onClose }: { person: StaffMember; onClose: () => void }) {
  const remove = useSave(() => api.delete(`/staff/${person.id}`), onClose);
  const jobsLeft = remove.error?.code === 'JOBS_LEFT';
  return (
    <Dialog title={`Remove ${person.name}?`} onClose={onClose}>
      <div className="space-y-4">
        <p>
          They are logged out at once and cannot log in or be given jobs. Their past work stays
          saved, and you can bring them back.
        </p>
        <ErrorNote error={remove.error} />
        <div className="flex flex-wrap gap-2">
          {jobsLeft ? (
            <ButtonLink to="/calendar">Open the calendar</ButtonLink>
          ) : (
            <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate(undefined)}>
              Remove from staff
            </Button>
          )}
          <Button look="plain" onClick={onClose}>
            Keep them
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function BringBack({ person }: { person: StaffMember }) {
  const back = useSave(() => api.post(`/staff/${person.id}/bring-back`));
  return (
    <>
      <Button look="quiet" busy={back.isPending} onClick={() => back.mutate(undefined)}>
        Bring back
      </Button>
      <ErrorNote error={back.error} />
    </>
  );
}
