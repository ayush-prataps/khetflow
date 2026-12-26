import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Check, Plus } from 'lucide-react';
import { count, day, hours, rupees } from '@shared/format.ts';
import { CLAIM_STAGES, type ClaimStage } from '@shared/labels.ts';
import { claimInput, loanInput, payoutInput, priceInput } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { Claim, Loan, Machine, PayRow } from '../lib/types.ts';
import { Dialog, SelectBox, TextBox } from './form.tsx';
import { Button, Empty, ErrorNote, Loaded, Tag } from './ui.tsx';

/** Hours times pay, less what was paid. The hours come from the hour meter, so nobody writes them. */
export function OperatorPay() {
  const pay = useQuery({
    queryKey: ['pay'],
    queryFn: () => api.get<PayRow[]>('/business/pay'),
  });
  const [open, setOpen] = useState<{ person: PayRow; to: 'pay' | 'rate' } | null>(null);
  const close = () => setOpen(null);
  return (
    <Loaded query={pay} rows={8}>
      {(people) => {
        const left = people.reduce((sum, person) => sum + person.left_paise, 0);
        return (
          <section>
            <h2>{left ? `${rupees(left)} to pay to operators` : 'Every operator is paid'}</h2>
            <p className="text-soft">
              Every hour the engine ran on their jobs is paid, stuck time too. A new pay per hour is
              for new jobs only.
            </p>
            {!people.length && <Empty title="No operators yet.">Add them under Staff.</Empty>}
            <ul className="border-line divide-line mt-3 divide-y border-y">
              {people.map((person) => (
                <li
                  key={person.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"
                >
                  <div className="min-w-56 flex-1">
                    <p className="font-medium">{person.name}</p>
                    <p className="text-soft">
                      {person.hours
                        ? `${hours(person.hours)}, earned ${rupees(person.earned_paise)}, paid ${rupees(person.paid_paise)}`
                        : 'No finished job yet'}
                      {person.last_paid_on && ` (last on ${day(person.last_paid_on)})`}
                    </p>
                  </div>
                  <Button look="quiet" onClick={() => setOpen({ person, to: 'rate' })}>
                    {rupees(person.pay_per_hour_paise)} an hour
                  </Button>
                  <span className="flex min-w-44 items-center justify-end gap-3">
                    {person.left_paise > 0 ? (
                      <>
                        <span className="font-semibold tabular-nums">
                          {rupees(person.left_paise)}
                        </span>
                        <Button look="plain" onClick={() => setOpen({ person, to: 'pay' })}>
                          Pay
                        </Button>
                      </>
                    ) : (
                      <span className="text-soft">Nothing to pay</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {open?.to === 'pay' && (
              <RupeesDialog
                title={`Pay ${open.person.name}`}
                label="Amount in rupees"
                hint={`${rupees(open.person.left_paise)} is left to pay. Change it if you pay a part.`}
                start={open.person.left_paise / 100}
                schema={payoutInput}
                save={(input) => api.post(`/business/pay/${open.person.id}`, input)}
                action="Save as paid"
                onClose={close}
              />
            )}
            {open?.to === 'rate' && (
              <RupeesDialog
                title={`Pay of ${open.person.name}`}
                label="Rupees for one hour"
                hint="For jobs finished from now on. Past jobs keep their pay."
                start={open.person.pay_per_hour_paise / 100}
                schema={priceInput}
                save={(input) => api.put(`/business/pay/${open.person.id}/rate`, input)}
                action="Save"
                onClose={close}
              />
            )}
          </section>
        );
      }}
    </Loaded>
  );
}

function RupeesDialog(props: {
  title: string;
  label: string;
  hint: string;
  start: number;
  schema: typeof payoutInput | typeof priceInput;
  save: (input: object) => Promise<unknown>;
  action: string;
  onClose: () => void;
}) {
  const { values, set, errors, setErrors, check } = useForm({ rupees: String(props.start) });
  const save = useSave(props.save, props.onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(props.schema);
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label={props.label}
          hint={props.hint}
          inputMode="decimal"
          autoComplete="off"
          value={values.rupees}
          onChange={(event) => set('rupees', event.target.value)}
          error={errors.rupees}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          {props.action}
        </Button>
      </form>
    </Dialog>
  );
}

export function LoansAndSubsidy() {
  const loans = useQuery({
    queryKey: ['loans'],
    queryFn: () => api.get<Loan[]>('/business/loans'),
  });
  const claims = useQuery({
    queryKey: ['claims'],
    queryFn: () => api.get<Claim[]>('/business/claims'),
  });
  const [open, setOpen] = useState<'loan' | 'claim' | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="space-y-10">
      <section>
        <div className="flex items-center justify-between gap-4">
          <h2>Machine loans</h2>
          <Button look="quiet" className="-mr-4" onClick={() => setOpen('loan')}>
            <Plus className="size-4" aria-hidden /> Add loan
          </Button>
        </div>
        <Loaded query={loans} rows={3}>
          {(all) =>
            all.length ? (
              <ul className="border-line divide-line mt-2 divide-y border-y">
                {all.map((loan) => (
                  <LoanRow key={loan.id} loan={loan} />
                ))}
              </ul>
            ) : (
              <Empty title="No loans.">Add one to see when its next EMI is due.</Empty>
            )
          }
        </Loaded>
      </section>
      <section>
        <div className="flex items-center justify-between gap-4">
          <h2>Subsidy from the government</h2>
          <Button look="quiet" className="-mr-4" onClick={() => setOpen('claim')}>
            <Plus className="size-4" aria-hidden /> Add claim
          </Button>
        </div>
        <Loaded query={claims} rows={2}>
          {(all) =>
            all.length ? (
              <ul className="mt-2 space-y-4">
                {all.map((claim) => (
                  <ClaimCard key={claim.id} claim={claim} />
                ))}
              </ul>
            ) : (
              <Empty title="No claim yet.">Add one when you apply for a new machine.</Empty>
            )
          }
        </Loaded>
      </section>
      {open === 'loan' && <LoanDialog onClose={close} />}
      {open === 'claim' && <ClaimDialog onClose={close} />}
    </div>
  );
}

function LoanRow({ loan }: { loan: Loan }) {
  const next = loan.next_due_on;
  const paid = useSave(() => api.post(`/business/loans/${loan.id}/paid`, { dueOn: next }));
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-56 flex-1">
        <p>
          <span className="font-medium">{loan.code}</span>{' '}
          <span className="text-soft">
            {loan.name}, {loan.lender}
          </span>
        </p>
        <p className="text-soft">
          {rupees(loan.emi_paise)} a month, {loan.paid} of {loan.total} paid
        </p>
      </div>
      {next ? (
        <>
          {loan.overdue ? (
            <Tag tone="bad">
              {count(loan.overdue, 'EMI')} overdue since {day(next)}, {rupees(loan.overdue_paise)}
            </Tag>
          ) : (
            <span>Next on {day(next)}</span>
          )}
          <Button
            look={loan.overdue ? 'primary' : 'plain'}
            busy={paid.isPending}
            onClick={() => paid.mutate(undefined)}
          >
            Mark {day(next)} as paid
          </Button>
        </>
      ) : (
        <Tag tone="good">Fully paid</Tag>
      )}
      {paid.error && (
        <div className="basis-full">
          <ErrorNote error={paid.error} />
        </div>
      )}
    </li>
  );
}

const NEXT_STEP: Record<ClaimStage, string> = {
  APPLIED: 'The machine was checked',
  INSPECTED: 'It was approved',
  APPROVED: 'The money came',
  RECEIVED: '',
};
const WAITING_FOR: Record<ClaimStage, string> = {
  APPLIED: 'Waiting for the officer to check the machine',
  INSPECTED: 'Waiting for the approval',
  APPROVED: 'Waiting for the money',
  RECEIVED: 'Finished',
};

function ClaimCard({ claim }: { claim: Claim }) {
  const stages = Object.keys(CLAIM_STAGES) as ClaimStage[];
  const at = stages.indexOf(claim.stage);
  const move = useSave(() => api.put(`/business/claims/${claim.id}/stage`, { stage: claim.next }));
  return (
    <li className="border-line rounded-xl border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p>
          <span className="font-medium">{claim.code}</span>{' '}
          <span className="text-soft">{claim.name}</span>
        </p>
        <p className="text-xl font-semibold tabular-nums">{rupees(claim.amount_paise)}</p>
      </div>
      <p className="text-soft">
        {claim.percent}% of {rupees(claim.machine_cost_paise)}, applied on {day(claim.applied_on)}
      </p>
      <ol className="mt-4 grid gap-2 sm:grid-cols-4">
        {stages.map((stage, i) => (
          <li
            key={stage}
            aria-current={i === at ? 'step' : undefined}
            className={`flex items-center gap-2 border-t-4 pt-2 ${i <= at ? 'border-leaf font-medium' : 'border-line text-soft'}`}
          >
            {i <= at && <Check className="text-leaf size-4" aria-hidden />}
            {CLAIM_STAGES[stage]}
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p>
          {claim.received_on
            ? `The money came on ${day(claim.received_on)}`
            : WAITING_FOR[claim.stage]}
        </p>
        {claim.next && (
          <Button look="plain" busy={move.isPending} onClick={() => move.mutate(undefined)}>
            {NEXT_STEP[claim.stage]}
          </Button>
        )}
      </div>
      <ErrorNote error={move.error} />
    </li>
  );
}

function MachineBox(props: { value: string; error?: string; onChange: (id: string) => void }) {
  const machines = useQuery({
    queryKey: ['machines'],
    queryFn: () => api.get<Machine[]>('/upkeep/machines'),
  });
  return (
    <SelectBox
      label="Machine"
      value={props.value}
      error={props.error}
      onChange={(event) => props.onChange(event.target.value)}
    >
      <option value="">Choose</option>
      {machines.data
        ?.filter((machine) => machine.active)
        .map((machine) => (
          <option key={machine.id} value={machine.id}>
            {machine.code}, {machine.name}
          </option>
        ))}
    </SelectBox>
  );
}

function LoanDialog({ onClose }: { onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    machineId: '',
    lender: '',
    rupees: '',
    firstDue: dayFromToday(30),
    months: '',
  });
  const save = useSave((input: object) => api.post('/business/loans', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(loanInput);
    if (input) save.mutate(input);
  };
  const box = (name: 'lender' | 'rupees' | 'months' | 'firstDue') => ({
    value: values[name],
    error: errors[name],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => set(name, event.target.value),
  });
  return (
    <Dialog title="Add loan" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <MachineBox
          value={values.machineId}
          error={errors.machineId}
          onChange={(id) => set('machineId', id)}
        />
        <TextBox label="Bank" {...box('lender')} />
        <TextBox label="EMI in rupees" inputMode="decimal" {...box('rupees')} />
        <TextBox label="Next EMI is due on" type="date" {...box('firstDue')} />
        <TextBox label="How many EMIs are left" inputMode="numeric" {...box('months')} />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Add loan
        </Button>
      </form>
    </Dialog>
  );
}

function ClaimDialog({ onClose }: { onClose: () => void }) {
  const { values, set, errors, setErrors, check } = useForm({
    machineId: '',
    rupees: '',
    percent: '40',
    appliedOn: dayFromToday(),
  });
  const save = useSave((input: object) => api.post('/business/claims', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(claimInput);
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  const amount = (Number(values.rupees) * Number(values.percent)) / 100;
  const box = (name: 'rupees' | 'percent' | 'appliedOn') => ({
    value: values[name],
    error: errors[name],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => set(name, event.target.value),
  });
  return (
    <Dialog title="Add subsidy claim" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <MachineBox
          value={values.machineId}
          error={errors.machineId}
          onChange={(id) => set('machineId', id)}
        />
        <TextBox label="What the machine cost, in rupees" inputMode="decimal" {...box('rupees')} />
        <TextBox
          label="Percent the government pays"
          inputMode="decimal"
          hint={amount > 0 ? `That is ${rupees(Math.round(amount * 100))}` : undefined}
          {...box('percent')}
        />
        <TextBox label="Applied on" type="date" max={dayFromToday()} {...box('appliedOn')} />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Add claim
        </Button>
      </form>
    </Dialog>
  );
}
