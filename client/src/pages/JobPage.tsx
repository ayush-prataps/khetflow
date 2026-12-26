import { useQuery } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useParams } from 'react-router';
import { acres, dayAndTime, hours, litres, phoneNumber, rupees } from '@shared/format.ts';
import { chargeFor, STUCK_MINUTES, type StuckMinutes } from '@shared/job.ts';
import { ANSWERS, JOB_STATUS, RENTAL_UNITS } from '@shared/labels.ts';
import { settleInput } from '@shared/schemas.ts';
import { Choices, TextBox } from '../components/form.tsx';
import {
  BackLink,
  Button,
  ButtonLink,
  Empty,
  ErrorNote,
  Facts,
  Loaded,
  PageHeader,
  Tag,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import type { JobRecord } from '../lib/types.ts';

const TONES = { PLANNED: 'calm', STARTED: 'good', HELD: 'wait', DONE: 'good' } as const;

/** What was recorded on one job, and what the farmer answered. */
export function JobPage() {
  const { id } = useParams();
  const job = useQuery({
    queryKey: ['job', id],
    queryFn: () => api.get<JobRecord>(`/jobs/${id}`),
    refetchInterval: 30_000,
  });
  return (
    <>
      <BackLink to="/bills">Bills</BackLink>
      <Loaded query={job}>
        {(shown) => (
          <>
            <PageHeader
              title={`${shown.rental} for ${shown.farmer}`}
              note={`${shown.field}, ${shown.village}. Booking ${shown.token_no}`}
            >
              <Tag tone={TONES[shown.status]}>{JOB_STATUS[shown.status]}</Tag>
              {shown.charge && (
                <ButtonLink to={`/bills/${shown.charge.bill_id}`} look="plain">
                  Open the bill
                </ButtonLink>
              )}
            </PageHeader>
            <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
              <div className="space-y-8">
                {shown.status === 'HELD' && <Settle job={shown} />}
                <Recorded job={shown} />
              </div>
              <Proof job={shown} />
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}

function Recorded({ job }: { job: JobRecord }) {
  const finished = job.meter_end !== null;
  return (
    <section>
      <h2 className="mb-2">Recorded by {job.operator}</h2>
      <Facts
        rows={[
          ['Started', job.started_at ? dayAndTime(job.started_at) : 'Not yet'],
          ['Finished', job.finished_at && dayAndTime(job.finished_at)],
          ['Machine', job.machines.map((one) => one.code).join(' and ')],
          [
            'Hour meter',
            job.meter_start !== null &&
              (finished
                ? `${job.meter_start} to ${job.meter_end}, ${hours(chargeOf(job).engineHours)}`
                : `${job.meter_start} at the start`),
          ],
          ['Stuck', finished && (job.stuck_hours ? hours(job.stuck_hours) : 'No')],
          ['Farmer said', `${job.said ? `${job.said}, which is ` : ''}${acres(job.booked_acres!)}`],
          ['Measured', finished && <strong key="acres">{acres(job.area_acres!)}</strong>],
          [
            'Diesel',
            job.diesel.length > 0 &&
              job.diesel
                .map(
                  (fill) => `${litres(fill.litres)} in ${fill.code}, ${dayAndTime(fill.filled_at)}`,
                )
                .join('; '),
          ],
          [
            'Charged',
            job.charge &&
              `${rupees(job.charge.amount_paise)}, ${job.charge.unit === 'HOUR' ? hours(job.charge.quantity) : acres(job.charge.quantity)} × ${rupees(job.charge.rate_paise)}`,
          ],
        ]}
      />
    </section>
  );
}

/** Needs a finished job. */
const chargeOf = (job: JobRecord, changes: { acres?: number; stuckHours?: number } = {}) =>
  chargeFor({
    unit: job.unit,
    ratePaise: job.rate_paise,
    meterStart: job.meter_start!,
    meterEnd: job.meter_end!,
    acres: job.area_acres!,
    stuckHours: job.stuck_hours!,
    ...changes,
  });

function Proof({ job }: { job: JobRecord }) {
  const { confirmation, settled } = job;
  if (!confirmation || !job.photo_file_id)
    return (
      <Empty title="Nothing to show yet.">The photo and signature come when it is finished.</Empty>
    );
  return (
    <section className="space-y-6">
      <div>
        <h2 className="mb-2">Finished field</h2>
        <img
          src={`/api/files/${job.photo_file_id}`}
          alt={`The finished field of ${job.farmer}`}
          className="border-line max-h-96 rounded-lg border object-contain"
        />
      </div>
      <div>
        <h2>{ANSWERS[confirmation.answer]}</h2>
        {confirmation.note && <p>&quot;{confirmation.note}&quot;</p>}
        {confirmation.signature_file_id && (
          <img
            src={`/api/files/${confirmation.signature_file_id}`}
            alt={`Signature of ${confirmation.signer_name}`}
            className="border-line mt-2 h-28 rounded-lg border bg-white p-2"
          />
        )}
        <p className="text-soft mt-1">
          {confirmation.signer_name && `${confirmation.signer_name}, `}
          {dayAndTime(confirmation.answered_at)}. The phone showed {hours(confirmation.shown_hours)}{' '}
          worked, {acres(confirmation.shown_acres)} and {rupees(confirmation.shown_amount_paise)}.
        </p>
      </div>
      {settled && (
        <div>
          <h2>Settled by {settled.by}</h2>
          <p>&quot;{settled.note}&quot;</p>
          <p className="text-soft">{dayAndTime(settled.at)}</p>
        </div>
      )}
    </section>
  );
}

/** The office changes what was recorded, never the amount. */
function Settle({ job }: { job: JobRecord }) {
  const { values, set, errors, check } = useForm({
    acres: String(job.area_acres),
    stuck: String(job.stuck_hours! * 60) as StuckMinutes,
    note: '',
  });
  const stuckHours = Number(values.stuck) / 60;
  const save = useSave((input: object) => api.post(`/jobs/${job.id}/settle`, input));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(settleInput, { ...values, stuckHours });
    if (input) save.mutate(input);
  };
  const { quantity, amountPaise } = chargeOf(job, { acres: Number(values.acres) || 0, stuckHours });
  return (
    <form onSubmit={submit} noValidate className="bg-shade space-y-4 rounded-xl p-5">
      <div>
        <h2>Settle with {job.farmer}</h2>
        <p>
          Call{' '}
          <a href={`tel:${job.phone}`} className="text-leaf font-medium">
            {phoneNumber(job.phone)}
          </a>
          , agree the figures, then put it on the bill.
        </p>
      </div>
      <TextBox
        label="Acres agreed"
        inputMode="decimal"
        value={values.acres}
        onChange={(event) => set('acres', event.target.value)}
        error={errors.acres}
      />
      <Choices
        label="Time stuck"
        value={values.stuck}
        options={STUCK_MINUTES as Record<StuckMinutes, string>}
        onChange={(minutes) => set('stuck', minutes)}
        error={errors.stuckHours ?? save.error?.fields.stuckHours}
      />
      <TextBox
        label="What was agreed"
        value={values.note}
        onChange={(event) => set('note', event.target.value)}
        error={errors.note}
        placeholder="Measured again with the farmer"
      />
      {quantity > 0 && (
        <p className="text-lg">
          Comes to <strong className="tabular-nums">{rupees(amountPaise)}</strong>, at{' '}
          {rupees(job.rate_paise)} per {RENTAL_UNITS[job.unit]}
        </p>
      )}
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending}>
        Put it on the bill
      </Button>
    </form>
  );
}
