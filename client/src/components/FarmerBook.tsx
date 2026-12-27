import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Search } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { atHour, DAY_ENDS, DAY_STARTS, dayOf } from '@shared/days.ts';
import { jobMinutes, usualCrop } from '@shared/job.ts';
import { ownBookingInput } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { BookingSaved, DayPlan, FarmerPageData } from '../lib/types.ts';
import { isFound, WORDS, type Words } from '../lib/words.ts';
import { Back, CallOffice, Spoken } from './FarmerPieces.tsx';
import { Choices, SelectBox, TextBox } from './form.tsx';
import { BIG, Button, ErrorNote, Loaded } from './ui.tsx';
import { ToolDays } from './WhatAndWhen.tsx';

type FreeType = FarmerPageData['free'][number];
interface Props {
  data: FarmerPageData;
  words: Words;
  onDone: () => void;
}

/** First what, then when. */
export function FarmerBook(props: Props) {
  const { data, words, onDone } = props;
  // The machine is in the address, so the phone's back button returns to the list.
  const [address, setAddress] = useSearchParams();
  const type = data.free.find((one) => one.code === address.get('machine'));
  const [saved, setSaved] = useState<BookingSaved | null>(null);
  if (saved)
    return (
      <div className="space-y-5">
        <p className="text-leaf-dark flex items-center gap-2 text-2xl font-semibold">
          <Check className="size-8" aria-hidden /> {words.booked}
        </p>
        {saved.time && <p className="text-xl font-semibold">{words.when(saved.time.start)}</p>}
        <Spoken body={saved.message} words={words} />
        <Button className={BIG} onClick={onDone}>
          {words.yourWork}
        </Button>
      </div>
    );
  if (!type)
    return (
      <WhichMachine {...props} onPick={({ code }) => setAddress({ show: 'book', machine: code })} />
    );
  return (
    <>
      <Back words={words} onBack={() => setAddress({ show: 'book' })} />
      <h1>{words.machine(type.code, type.name)}</h1>
      <p className="text-soft mb-5">{words.price(type.rate_paise, type.unit)}</p>
      {type.unit === 'DAY' ? (
        <ToolForm {...{ words, type }} onSaved={setSaved} />
      ) : data.fields.length ? (
        <MachineForm {...{ data, words, type }} onSaved={setSaved} />
      ) : (
        <div className="space-y-4">
          <p>{words.noField}</p>
          <CallOffice {...{ data, words }} />
        </div>
      )}
    </>
  );
}

/** Everything there is, with what is free now. Typing a name or a kind of work makes it shorter. */
function WhichMachine({ data, words, onDone, onPick }: Props & { onPick: (t: FreeType) => void }) {
  const [search, setSearch] = useState('');
  const found = data.free.filter((type) => isFound(search, type.code, type.name));
  return (
    <>
      <Back words={words} onBack={onDone} />
      <h1 className="mb-3">{words.which}</h1>
      <label className="border-line focus-within:outline-leaf mb-1 flex items-center gap-2 rounded-lg border bg-white px-3 focus-within:outline-2">
        <Search className="text-soft size-5 shrink-0" aria-hidden />
        <input
          type="search"
          aria-label={words.search}
          placeholder={words.search}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-h-12 w-full outline-none"
        />
      </label>
      <p className="text-soft mb-4 text-sm">{words.searchHint}</p>
      {!found.length && <p className="mb-3">{words.noMatch}</p>}
      <ul className="space-y-2">
        {(found.length ? found : data.free).map((type) => {
          const isFree = type.unit === 'DAY' ? !!type.toolsLeft : !!type.firstFree;
          return (
            <li key={type.id}>
              <button
                type="button"
                onClick={() => onPick(type)}
                className="border-line hover:bg-shade block w-full rounded-xl border px-4 py-3 text-left"
              >
                <span className="flex justify-between gap-3">
                  <span className="text-lg font-semibold">
                    {words.machine(type.code, type.name)}
                  </span>
                  <span className="text-soft shrink-0 pt-0.5">
                    {words.price(type.rate_paise, type.unit)}
                  </span>
                </span>
                <span className={isFree ? 'text-leaf-dark' : 'text-soft'}>
                  {type.unit === 'DAY'
                    ? words.left(type.toolsLeft ?? 0)
                    : type.firstFree
                      ? words.from(type.firstFree)
                      : words.full}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const useBook = (onSaved: (saved: BookingSaved) => void) =>
  useSave((input: object) => api.post<BookingSaved>('/farmer-page/bookings', input), onSaved);

/** Our messages are in English, so the Hindi page says it in its own words. */
const Failed = ({ error, words }: { error: Error | null; words: Words }) =>
  error && <ErrorNote error={words === WORDS.en ? error : { message: words.failed }} />;

interface FormProps {
  words: Words;
  type: FreeType;
  onSaved: (saved: BookingSaved) => void;
}

function ToolForm({ words, type, onSaved }: FormProps) {
  const { values, change, errors, setErrors, check } = useForm({
    day: dayFromToday(),
    until: dayFromToday(1),
  });
  const save = useBook(onSaved);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(ownBookingInput, { ...values, rentalTypeId: type.id });
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <ToolDays {...values} errors={errors} words={words.tool} onChange={change} />
      <p className="text-soft">{words.toolNote}</p>
      <Failed error={save.error} words={words} />
      <Button type="submit" className={BIG} busy={save.isPending}>
        {words.bookNow}
      </Button>
    </form>
  );
}

const FIRST = DAY_STARTS * 60;
const LAST = DAY_ENDS * 60;
/** Minutes since midnight in India, and back to a moment. */
const minutesOf = (at: string) => (+new Date(at) - +atHour(dayOf(at), 0)) / 60_000;
const momentOf = (day: string, minutes: number) => atHour(day, minutes / 60).toISOString();
const steps = (from: number, to: number) =>
  Array.from({ length: Math.max(0, (to - from) / 15 + 1) }, (_, i) => from + i * 15);

/** The field says how long the work takes, so the end is filled in and only the start is chosen. */
function MachineForm({ data, words, type, onSaved }: FormProps & { data: FarmerPageData }) {
  const lengthOf = (fieldId: number) =>
    jobMinutes(
      data.fields.find((field) => field.id === fieldId)!.area_acres,
      type.minutes_per_acre!,
    );
  const firstField = data.fields[0]!.id;
  const [soonest] = useState(() => type.firstFree ?? momentOf(dayFromToday(1), 8 * 60));
  const { values, change, errors, setErrors, check } = useForm({
    fieldId: firstField,
    crop: usualCrop(dayFromToday()),
    day: dayOf(soonest),
    start: minutesOf(soonest),
    end: Math.min(LAST, minutesOf(soonest) + lengthOf(firstField)),
  });
  const { fieldId, day, start, end } = values;
  const minutes = lengthOf(fieldId);
  const save = useBook(onSaved);
  const hours = useQuery({
    queryKey: ['farmer-day', type.id, fieldId, day],
    queryFn: () =>
      api.get<DayPlan>(`/farmer-page/day?rentalTypeId=${type.id}&fieldId=${fieldId}&from=${day}`),
    enabled: !!day,
    refetchInterval: 30_000,
  });
  /** A new start or field moves the end along with it. */
  const update = (changes: Partial<typeof values>) => {
    const next = { ...values, ...changes };
    const until = Math.min(LAST, next.start + lengthOf(next.fieldId));
    change({ ...changes, end: until });
    save.reset();
  };
  const field = data.fields.find((one) => one.id === fieldId)!;
  const already = data.bookings.find((one) => one.code === type.code && one.field === field.name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (end - start < minutes) return setErrors({ end: words.tooShort(words.length(minutes)) });
    const input = check(ownBookingInput, {
      ...values,
      rentalTypeId: type.id,
      start: momentOf(day, start),
      end: momentOf(day, end),
    });
    if (input) save.mutate(input);
  };
  const time = (at: number) => (
    <option key={at} value={at}>
      {words.clock(momentOf(day || dayFromToday(), at))}
    </option>
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Choices
        label={words.whichField}
        value={String(fieldId)}
        options={Object.fromEntries(
          data.fields.map((one) => [one.id, `${one.name}, ${words.acres(one.area_acres)}`]),
        )}
        onChange={(id) => update({ fieldId: Number(id) })}
      />
      {already ? (
        <p className="bg-mustard-light rounded-lg px-4 py-3">
          {words.already(already.planned_start ? words.when(already.planned_start) : '')}
        </p>
      ) : minutes > LAST - FIRST ? (
        <>
          <p className="bg-mustard-light rounded-lg px-4 py-3">{words.tooBig}</p>
          <CallOffice {...{ data, words }} />
        </>
      ) : (
        <>
          <Choices
            label={words.crop}
            value={values.crop}
            options={words.crops}
            onChange={(crop) => change({ crop })}
          />
          <div className="space-y-4">
            <TextBox
              label={words.day}
              type="date"
              min={dayFromToday()}
              value={day}
              onChange={(event) => update({ day: event.target.value })}
              error={errors.day}
            />
            {day && (
              <Loaded query={hours} rows={3}>
                {(plan) => (
                  <DayHours
                    // After a "no" this is the newest answer: someone else was quicker.
                    plan={save.error?.instead ?? plan}
                    name={words.machine(type.code, type.name)}
                    {...{ data, words }}
                    onTake={(at) => update({ day: dayOf(at), start: minutesOf(at) })}
                  />
                )}
              </Loaded>
            )}
            <div className="grid grid-cols-2 gap-4">
              <SelectBox
                label={words.start}
                value={start}
                onChange={(event) => update({ start: Number(event.target.value) })}
                error={errors.start}
              >
                {steps(FIRST, LAST - 30).map(time)}
              </SelectBox>
              <SelectBox
                label={words.end}
                value={end}
                onChange={(event) => {
                  change({ end: Number(event.target.value) });
                  save.reset();
                }}
                error={errors.end}
              >
                {steps(start + 30, LAST).map(time)}
              </SelectBox>
            </div>
            <p className="text-soft">{words.needs(words.length(minutes))}</p>
          </div>
          {save.error?.instead ? (
            <ErrorNote error={{ message: words.notFree }} />
          ) : (
            <Failed error={save.error} words={words} />
          )}
          <Button type="submit" className={BIG} busy={save.isPending} disabled={!day}>
            {words.bookNow}
          </Button>
        </>
      )}
    </form>
  );
}

/** The chosen day from morning to evening: from when until when the machine is free. */
function DayHours(props: {
  plan: DayPlan;
  name: string;
  data: FarmerPageData;
  words: Words;
  onTake: (at: string) => void;
}) {
  const { plan, name, data, words, onTake } = props;
  const { day, rain, hours, next } = plan;
  const hasFree = hours.some((one) => one.free);
  return (
    <section className="border-line space-y-3 rounded-xl border px-4 py-3">
      <h2>{words.dayPlan(name, day)}</h2>
      {rain ? (
        <p className="font-medium">{words.rainy}</p>
      ) : (
        <ul className="divide-line divide-y">
          {hours.map((one) => (
            <li key={one.from} className="flex min-h-12 items-center justify-between gap-3">
              <span className={one.free ? 'text-leaf-dark font-medium' : 'text-soft'}>
                {words.clock(one.from)} - {words.clock(one.to)}
              </span>
              {one.free ? (
                <Button look="plain" onClick={() => onTake(one.from)}>
                  {words.free}: {words.take}
                </Button>
              ) : (
                <span className="text-soft">{words.busy}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && !hasFree && (
        <Button look="plain" className={BIG} onClick={() => onTake(next)}>
          {words.next(next)}
        </Button>
      )}
      {!next && (
        <>
          <p>{words.full}</p>
          <CallOffice {...{ data, words }} />
        </>
      )}
    </section>
  );
}
