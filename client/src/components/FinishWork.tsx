import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import type { z } from 'zod';
import { acres } from '@shared/format.ts';
import { meterProblem, STUCK_MINUTES, type StuckMinutes } from '@shared/job.ts';
import { workInput } from '@shared/schemas.ts';
import { useForm } from '../lib/hooks.ts';
import type { JobOnPhone } from '../lib/myJobs.ts';
import { shrinkPhoto } from '../lib/photo.ts';
import { Choices, TextBox } from './form.tsx';
import { BackLink, BIG, Button, ErrorNote } from './ui.tsx';

const WHOLE = { YES: 'Yes, all of it', NO: 'No, some is left' };
/** Farmers say sizes roughly, so a small difference is not worth a question. */
const WORTH_ASKING = 0.25;

export type Work = z.output<typeof workInput>;

/** What the operator reads off the meter and the field when the work is over. */
export function FinishWork(props: {
  job: JobOnPhone;
  photo: Blob | null;
  onPhoto: (photo: Blob) => void;
  onReady: (work: Work) => void;
}) {
  const { job, photo } = props;
  const draft = `khetflow-work-${job.id}`;
  const [initial] = useState(() => ({
    meterStart: String(job.meter_start),
    meterEnd: '',
    acres: '',
    stuck: '0' as StuckMinutes,
    /** Whether the whole field is finished. After a breakdown it usually is not. */
    whole: (job.broken ? 'NO' : null) as keyof typeof WHOLE | null,
    leftAcres: '',
    ...readDraft(draft),
  }));
  const { values, set, errors, setErrors, check } = useForm(initial);
  const missing = Math.round((job.booked_acres! - Number(values.acres)) * 100) / 100;
  const askLeft = !!job.broken || (Number(values.acres) > 0 && missing >= WORTH_ASKING);
  const someLeft = askLeft && values.whole === 'NO';
  // An iPhone may reload the page while its camera is open, so what was typed is kept.
  useEffect(() => localStorage.setItem(draft, JSON.stringify(values)), [draft, values]);
  const [noPhoto, setNoPhoto] = useState(false);
  const shrink = useMutation({
    mutationFn: shrinkPhoto,
    onSuccess: (small) => {
      props.onPhoto(small);
      setNoPhoto(false);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const work = check(workInput, {
      ...values,
      stuckHours: Number(values.stuck) / 60,
      leftAcres: someLeft ? values.leftAcres || Math.max(0, missing) : 0,
    });
    setNoPhoto(!photo);
    if (!work) return;
    if (askLeft && !values.whole) return setErrors({ whole: 'Choose one' });
    const problem = meterProblem(work.meterStart, job.last_reading);
    if (problem) setErrors({ meterStart: problem });
    else if (photo) props.onReady(work);
  };
  const box = (key: 'meterStart' | 'meterEnd' | 'acres' | 'leftAcres') => ({
    inputMode: 'decimal' as const,
    autoComplete: 'off',
    value: values[key],
    onChange: (event: { target: { value: string } }) => set(key, event.target.value),
    error: errors[key],
  });
  return (
    <>
      <BackLink to={`/jobs/${job.id}`}>Back</BackLink>
      <h1 className="mb-4">Finish work for {job.farmer}</h1>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="grid grid-cols-2 items-start gap-3">
          <TextBox label="Hour meter at start" {...box('meterStart')} />
          <TextBox label="Hour meter now" {...box('meterEnd')} />
        </div>
        <TextBox
          label="Acres finished"
          {...box('acres')}
          error={errors.acres}
          hint={`Farmer said ${job.said ? `${job.said}, which is ` : ''}${acres(job.booked_acres!)}`}
        />
        {askLeft && (
          <Choices
            label="Is the whole field finished?"
            value={values.whole}
            options={WHOLE}
            onChange={(whole) => set('whole', whole)}
            error={errors.whole}
          />
        )}
        {someLeft && (
          <TextBox
            label="Acres left to do"
            placeholder={missing > 0 ? String(missing) : ''}
            {...box('leftAcres')}
            hint="Booked again by itself. The farmer does not need to call"
          />
        )}
        <Choices
          label="Was the machine stuck?"
          hint="Count only the time the engine was running"
          value={values.stuck}
          options={STUCK_MINUTES as Record<StuckMinutes, string>}
          onChange={(minutes) => set('stuck', minutes)}
          error={errors.stuckHours}
        />
        <PhotoBox photo={photo} busy={shrink.isPending} onFile={(file) => shrink.mutate(file)} />
        {noPhoto && !photo && <p className="text-brick">Take a photo of the finished field</p>}
        <ErrorNote error={shrink.error} />
        <Button type="submit" className={BIG} disabled={shrink.isPending}>
          Show to the farmer
        </Button>
      </form>
    </>
  );
}

function readDraft(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as object;
  } catch {
    return {};
  }
}

/** A file button, because phones switch off the live camera over plain http. */
function PhotoBox(props: { photo: Blob | null; busy: boolean; onFile: (file: File) => void }) {
  const { photo } = props;
  const show = useCallback(
    (image: HTMLImageElement) => {
      const address = URL.createObjectURL(photo!);
      image.src = address;
      return () => URL.revokeObjectURL(address);
    },
    [photo],
  );
  return (
    <label className="border-line hover:bg-shade has-focus-visible:outline-leaf block cursor-pointer overflow-hidden rounded-lg border has-focus-visible:outline-2">
      {photo && (
        <img ref={show} alt="The finished field" className="max-h-64 w-full object-cover" />
      )}
      <span className="flex min-h-14 items-center justify-center gap-2 text-lg font-medium">
        <Camera className="size-6" aria-hidden />
        {props.busy ? 'One moment...' : photo ? 'Take it again' : 'Photo of the finished field'}
      </span>
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) props.onFile(file);
          event.target.value = '';
        }}
      />
    </label>
  );
}
