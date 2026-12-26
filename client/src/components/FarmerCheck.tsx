import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { acres, hours, rupees } from '@shared/format.ts';
import { chargeFor } from '@shared/job.ts';
import { RENTAL_UNITS, type Answer } from '@shared/labels.ts';
import type { ApiError } from '../lib/api.ts';
import type { JobOnPhone } from '../lib/myJobs.ts';
import { saveStep } from '../lib/outbox.ts';
import type { User } from '../lib/types.ts';
import type { Work } from './FinishWork.tsx';
import { Dialog, TextBox } from './form.tsx';
import { SignaturePad } from './SignaturePad.tsx';
import { BackLink, BIG, Button, ErrorNote } from './ui.tsx';

/** The operator turns the phone to the farmer here. The figures are the ones the bill will have. */
export function FarmerCheck(props: {
  job: JobOnPhone;
  user: User;
  work: Work;
  photo: Blob;
  onSaved: () => void;
}) {
  const { job, user, work, photo } = props;
  const [signature, setSignature] = useState<Blob | null>(null);
  const [signer, setSigner] = useState(job.farmer);
  const [says, setSays] = useState('');
  const [asking, setAsking] = useState<'NOT_RIGHT' | 'NOT_HERE' | null>(null);
  const [missing, setMissing] = useState('');
  const { engineHours, quantity, amountPaise } = chargeFor({
    ...work,
    unit: job.unit,
    ratePaise: job.rate_paise,
  });
  const save = useMutation<void, ApiError, Answer>({
    mutationFn: async (answer) =>
      saveStep(user.id, job.id, {
        kind: 'FINISH',
        work,
        answer,
        signerName: answer === 'AGREED' ? signer.trim() : null,
        note: answer === 'NOT_RIGHT' ? says.trim() : null,
        shownAmountPaise: amountPaise,
        photo: await photo.arrayBuffer(),
        signature: answer === 'AGREED' ? await signature!.arrayBuffer() : null,
      }),
    onSuccess: () => {
      localStorage.removeItem(`khetflow-work-${job.id}`);
      props.onSaved();
    },
  });
  const agree = () => {
    const wrong = !signature
      ? 'Please sign in the box first'
      : signer.trim()
        ? ''
        : 'Enter the name';
    setMissing(wrong);
    if (!wrong) save.mutate('AGREED');
  };
  const byHour = job.unit === 'HOUR';
  const rows: [string, string, string?][] = [
    ['Engine ran', hours(engineHours), `Hour meter ${work.meterStart} to ${work.meterEnd}`],
    [
      'Stuck',
      work.stuckHours ? hours(work.stuckHours) : 'No',
      work.stuckHours && byHour ? 'You do not pay for this' : undefined,
    ],
    [
      'Field measured',
      acres(work.acres),
      `You said ${job.said ? `${job.said}, which is ` : ''}${acres(job.booked_acres!)}`,
    ],
    ...(work.leftAcres
      ? ([['Still to do', acres(work.leftAcres), 'We come again. You do not need to call']] as [
          string,
          string,
          string,
        ][])
      : []),
    ['Price', `${rupees(job.rate_paise)} per ${RENTAL_UNITS[job.unit]}`],
  ];
  return (
    <>
      <BackLink to={`/jobs/${job.id}?step=finish`}>Change the figures</BackLink>
      <h1>{job.farmer}, please check</h1>
      <p className="text-soft">
        {job.rental}, {job.field}
      </p>
      <dl className="border-line divide-line mt-4 divide-y border-y">
        {rows.map(([name, value, note]) => (
          <div key={name} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
            <dt className="text-lg">{name}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
            {note && <dd className="text-soft col-span-2">{note}</dd>}
          </div>
        ))}
      </dl>
      <div className="bg-leaf-light my-4 rounded-lg p-4">
        <p className="text-lg">To pay</p>
        <p className="text-4xl font-semibold tabular-nums">{rupees(amountPaise)}</p>
        <p>
          {byHour ? hours(quantity) : acres(quantity)} × {rupees(job.rate_paise)}
        </p>
      </div>
      <SignaturePad signed={!!signature} onChange={setSignature} />
      <div className="mt-3">
        <TextBox
          label="Name of who signs"
          value={signer}
          onChange={(event) => setSigner(event.target.value)}
        />
      </div>
      <div className="mt-4 space-y-3">
        {missing && !(signature && signer.trim()) && <p className="text-brick">{missing}</p>}
        <ErrorNote error={save.error} />
        <Button className={BIG} busy={save.isPending} onClick={agree}>
          Yes, this is right
        </Button>
        <div className="grid grid-cols-2 gap-3">
          <Button
            look="plain"
            className="min-h-14 sm:min-h-14"
            onClick={() => setAsking('NOT_RIGHT')}
          >
            Not right
          </Button>
          <Button
            look="plain"
            className="min-h-14 sm:min-h-14"
            onClick={() => setAsking('NOT_HERE')}
          >
            Farmer not here
          </Button>
        </div>
      </div>
      {asking && (
        <Dialog
          title={asking === 'NOT_RIGHT' ? 'What is not right?' : 'Farmer not here?'}
          onClose={() => setAsking(null)}
        >
          <form
            noValidate
            className="space-y-4"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (asking === 'NOT_HERE' || says.trim()) save.mutate(asking);
            }}
          >
            {asking === 'NOT_RIGHT' && (
              <TextBox
                label="What does the farmer say?"
                maxLength={200}
                value={says}
                onChange={(event) => setSays(event.target.value)}
              />
            )}
            <p className="text-soft">
              Nothing goes on the bill yet. The office calls {job.farmer} and settles it.
            </p>
            <ErrorNote error={save.error} />
            <Button
              type="submit"
              className={BIG}
              busy={save.isPending}
              disabled={asking === 'NOT_RIGHT' && !says.trim()}
            >
              Send to the office
            </Button>
          </form>
        </Dialog>
      )}
    </>
  );
}
