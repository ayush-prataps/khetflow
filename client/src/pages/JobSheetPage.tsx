import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Check, CirclePause, Fuel, IndianRupee, Phone, Wrench } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { acres, day, hours, litres, phoneNumber, rupees, time, weekday } from '@shared/format.ts';
import { chargeFor, meterProblem } from '@shared/job.ts';
import { dayOf } from '@shared/days.ts';
import { PROBLEMS, type Problem } from '@shared/labels.ts';
import { dieselInput, startInput } from '@shared/schemas.ts';
import { FarmerCheck } from '../components/FarmerCheck.tsx';
import { FinishWork, type Work } from '../components/FinishWork.tsx';
import { Choices, Dialog, TextBox } from '../components/form.tsx';
import { PaymentDialog, type Payment } from '../components/Payment.tsx';
import { BackLink, BIG, Button, ButtonLink, ErrorNote, Facts } from '../components/ui.tsx';
import type { ApiError } from '../lib/api.ts';
import { dayFromToday, useForm } from '../lib/hooks.ts';
import type { JobOnPhone } from '../lib/myJobs.ts';
import { dropSteps, saveStep } from '../lib/outbox.ts';
import type { User } from '../lib/types.ts';

interface Props {
  job: JobOnPhone;
  user: User;
}

/** One job from the start reading to the farmer's signature. */
export function JobSheetPage({ job, user }: Props) {
  const [address, setAddress] = useSearchParams();
  const navigate = useNavigate();
  // Kept here, so going back from the farmer's page does not lose the photo.
  const [work, setWork] = useState<Work | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const step = job.status === 'STARTED' ? address.get('step') : null;
  // The farmer must see the page from its top, not where the operator had scrolled to.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  if (step === 'farmer' && work && photo)
    return (
      <FarmerCheck
        {...{ job, user, work, photo }}
        onSaved={() => void navigate(`/jobs/${job.id}`, { replace: true })}
      />
    );
  if (step)
    return (
      <FinishWork
        {...{ job, photo }}
        onPhoto={setPhoto}
        onReady={(ready) => {
          setWork(ready);
          setAddress({ step: 'farmer' });
        }}
      />
    );
  return <Sheet job={job} user={user} />;
}

function Sheet({ job, user }: Props) {
  const [open, setOpen] = useState<'diesel' | 'broken' | 'pay' | null>(null);
  const working = job.status === 'PLANNED' || job.status === 'STARTED';
  const problem = job.steps.find((step) => step.problem)?.problem;
  const waitingDiesel = job.steps.filter(
    (step) => step.kind === 'DIESEL' && !job.diesel.some((fill) => fill.entry_id === step.key),
  );
  const fills = [
    ...job.diesel.map((fill) => ({ key: fill.entry_id, litres: fill.litres, at: fill.filled_at })),
    ...waitingDiesel.map((step) => ({
      key: step.key,
      litres: step.kind === 'DIESEL' ? step.litres : 0,
      at: new Date(step.savedAt).toISOString(),
    })),
  ];
  return (
    <>
      <BackLink to="/">My jobs</BackLink>
      <h1>{job.farmer}</h1>
      <p className="text-soft mb-4">
        {job.field}, {job.village}
      </p>
      <Facts
        rows={[
          [
            'When',
            `${weekday(job.planned_start)} ${day(job.planned_start)}, ${time(job.planned_start)}`,
          ],
          ['Work', job.rental],
          ['Take', job.machines.map((one) => one.code).join(' and ')],
          ['Field', `${acres(job.booked_acres!)}${job.said ? ` (farmer said ${job.said})` : ''}`],
          [
            'Farmer',
            <a
              key="call"
              href={`tel:${job.phone}`}
              className="text-leaf inline-flex items-center gap-2 font-medium"
            >
              <Phone className="size-4" aria-hidden /> {phoneNumber(job.phone)}
            </a>,
          ],
          ['Started', job.started_at && `${time(job.started_at)}, hour meter ${job.meter_start}`],
        ]}
      />
      {working && job.broken && (
        <p className="bg-mustard-light text-mustard mt-4 rounded-lg px-4 py-3 font-medium">
          {job.broken}. The mechanic knows.
          {job.status === 'STARTED' && ' Finish the work to bill what is done.'}
        </p>
      )}
      <div className="mt-6 space-y-3">
        {problem ? (
          <Refused job={job} problem={problem} />
        ) : job.status === 'PLANNED' ? (
          <StartWork job={job} user={user} />
        ) : job.status === 'STARTED' ? (
          <ButtonLink to="?step=finish" className={BIG}>
            Finish work
          </ButtonLink>
        ) : (
          <Finished job={job} onPay={() => setOpen('pay')} />
        )}
        <Button look="plain" className={BIG} onClick={() => setOpen('diesel')}>
          <Fuel className="size-5" aria-hidden /> Add diesel
        </Button>
        {working && !job.broken && !problem && (
          <Button look="plain" className={BIG} onClick={() => setOpen('broken')}>
            <Wrench className="size-5" aria-hidden /> Machine broke down
          </Button>
        )}
      </div>
      {fills.length > 0 && (
        <section className="mt-6">
          <h2>Diesel for this job</h2>
          <ul className="border-line divide-line mt-1 divide-y border-y">
            {fills.map((fill) => (
              <li key={fill.key} className="flex justify-between py-2">
                <span className="font-medium">{litres(fill.litres)}</span>
                <span className="text-soft">{time(fill.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open === 'diesel' && <DieselDialog job={job} user={user} onClose={() => setOpen(null)} />}
      {open === 'broken' && <BrokenDialog job={job} user={user} onClose={() => setOpen(null)} />}
      {open === 'pay' && <PayDialog job={job} user={user} onClose={() => setOpen(null)} />}
    </>
  );
}

function StartWork({ job, user }: Props) {
  const { values, set, errors, setErrors, check } = useForm({ meterStart: '' });
  const save = useMutation<void, ApiError, number>({
    mutationFn: (meterStart) => saveStep(user.id, job.id, { kind: 'START', meterStart }),
  });
  const on = dayOf(job.planned_start);
  if (on > dayFromToday())
    return (
      <p className="bg-shade rounded-lg px-4 py-3">
        You can start this job on {weekday(on)} {day(on)}.
      </p>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(startInput);
    if (!input) return;
    const problem = meterProblem(input.meterStart, job.last_reading);
    if (problem) setErrors({ meterStart: problem });
    else save.mutate(input.meterStart);
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <TextBox
        label={`Hour meter on ${job.machines[0]?.code} now`}
        inputMode="decimal"
        autoComplete="off"
        value={values.meterStart}
        onChange={(event) => set('meterStart', event.target.value)}
        error={errors.meterStart}
        hint={
          job.last_reading === null
            ? 'Engine hours, as shown on the machine'
            : `Last time it showed ${job.last_reading} hours`
        }
      />
      <ErrorNote error={save.error} />
      <Button type="submit" className={BIG} busy={save.isPending}>
        Start work
      </Button>
    </form>
  );
}

function Refused({ job, problem }: { job: JobOnPhone; problem: string }) {
  const again = useMutation({ mutationFn: () => dropSteps(job.id) });
  return (
    <div className="bg-brick-light space-y-3 rounded-lg p-4">
      <p className="text-brick font-medium">The office did not accept this: {problem}</p>
      <Button look="plain" className={BIG} busy={again.isPending} onClick={() => again.mutate()}>
        Enter it again
      </Button>
    </div>
  );
}

/** Cash or UPI in the field. It waits on the phone like every other step when there is no network. */
function PayDialog({ job, user, onClose }: Props & { onClose: () => void }) {
  const save = useMutation<void, ApiError, Payment>({
    mutationFn: (payment) => saveStep(user.id, job.id, { kind: 'PAYMENT', ...payment }),
    onSuccess: onClose,
  });
  return (
    <PaymentDialog
      farmer={job.farmer}
      owedPaise={job.owed_paise}
      busy={save.isPending}
      error={save.error}
      onSave={(payment, onError) => save.mutate(payment, { onError })}
      onClose={onClose}
    />
  );
}

function Finished({ job, onPay }: { job: JobOnPhone; onPay: () => void }) {
  const { workedHours, amountPaise } = chargeFor({
    unit: job.unit,
    ratePaise: job.rate_paise,
    meterStart: job.meter_start!,
    meterEnd: job.meter_end!,
    acres: job.area_acres!,
    stuckHours: job.stuck_hours!,
  });
  const signed = job.status === 'DONE';
  const Icon = signed ? Check : CirclePause;
  return (
    <div className={`rounded-lg p-4 ${signed ? 'bg-leaf-light' : 'bg-mustard-light'}`}>
      <p className="flex items-center gap-2 text-lg font-semibold">
        <Icon className="size-6 shrink-0" aria-hidden />
        {signed
          ? `Done. ${rupees(amountPaise)} ${job.steps.length ? 'goes' : 'is'} on the bill.`
          : 'Done. The office will call the farmer.'}
      </p>
      <p className="mt-1">
        {hours(workedHours)} worked, {acres(job.area_acres!)}
        {job.stuck_hours ? `, stuck for ${hours(job.stuck_hours)}` : ''}
      </p>
      {signed && (
        <p className="mt-1 font-medium">
          {job.owed_paise > 0
            ? `${job.farmer} has ${rupees(job.owed_paise)} to pay in all.`
            : `${job.farmer} has paid everything.`}
        </p>
      )}
      <div className="mt-3 space-y-3">
        {signed && job.owed_paise > 0 && (
          <Button className={BIG} onClick={onPay}>
            <IndianRupee className="size-5" aria-hidden /> Take payment
          </Button>
        )}
        <ButtonLink
          to="/"
          look={signed && job.owed_paise > 0 ? 'plain' : 'primary'}
          className={BIG}
        >
          See my jobs
        </ButtonLink>
      </div>
    </div>
  );
}

function DieselDialog({ job, user, onClose }: Props & { onClose: () => void }) {
  const { values, set, errors, check } = useForm({ litres: '' });
  const save = useMutation<void, ApiError, number>({
    mutationFn: (amount) => saveStep(user.id, job.id, { kind: 'DIESEL', litres: amount }),
    onSuccess: onClose,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(dieselInput.pick({ litres: true }));
    if (input) save.mutate(input.litres);
  };
  return (
    <Dialog title={`Diesel in ${job.machines[0]?.code}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label="Litres"
          inputMode="decimal"
          autoComplete="off"
          value={values.litres}
          onChange={(event) => set('litres', event.target.value)}
          error={errors.litres}
          hint={`Saved for ${job.machines[0]?.code} and this job`}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" className={BIG} busy={save.isPending}>
          Save diesel
        </Button>
      </form>
    </Dialog>
  );
}

/** Three taps: which machine, what is wrong, and whether any of the field is done. */
function BrokenDialog({ job, user, onClose }: Props & { onClose: () => void }) {
  const navigate = useNavigate();
  const started = job.status === 'STARTED';
  const [machine, setMachine] = useState(String(job.machines[0]?.id));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<'SOME' | 'NOTHING' | null>(started ? null : 'NOTHING');
  const save = useMutation<void, ApiError>({
    mutationFn: () =>
      saveStep(user.id, job.id, {
        kind: 'BREAKDOWN',
        machineId: Number(machine),
        wrong: problem!,
        nothingDone: done === 'NOTHING',
      }),
    onSuccess: () => {
      onClose();
      void navigate(done === 'SOME' ? '?step=finish' : '/');
    },
  });
  return (
    <Dialog title="Machine broke down" onClose={onClose}>
      <div className="space-y-5">
        {job.machines.length > 1 && (
          <Choices
            label="Which one?"
            value={machine}
            options={Object.fromEntries(job.machines.map((one) => [one.id, one.code]))}
            onChange={setMachine}
          />
        )}
        <Choices label="What is wrong?" value={problem} options={PROBLEMS} onChange={setProblem} />
        {started && (
          <Choices
            label="Is any of this field done?"
            value={done}
            options={{ SOME: 'Yes, some', NOTHING: 'No, nothing' }}
            onChange={setDone}
          />
        )}
        <p className="text-soft">
          The mechanic and the office see it at once. The farmers after this one get a message with
          their new time.
        </p>
        <ErrorNote error={save.error} />
        <Button
          className={BIG}
          busy={save.isPending}
          disabled={!problem || !done}
          onClick={() => save.mutate()}
        >
          Tell the mechanic
        </Button>
      </div>
    </Dialog>
  );
}
