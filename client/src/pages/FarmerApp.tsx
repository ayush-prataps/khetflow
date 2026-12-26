import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Phone, Volume2 } from 'lucide-react';
import { phoneNumber, rupees } from '@shared/format.ts';
import { usualCrop } from '@shared/job.ts';
import { ownBookingInput } from '@shared/schemas.ts';
import { Choices, Dialog } from '../components/form.tsx';
import { Brand, logOut } from '../components/Shell.tsx';
import { TimePicker, useTimes } from '../components/TimePicker.tsx';
import { BIG, Button, ErrorNote, Loaded, PhoneMessage, Tag } from '../components/ui.tsx';
import { ToolDays } from '../components/WhatAndWhen.tsx';
import type { ApiError } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { BookingSaved, FarmerPageData, OwnFreeDay, User } from '../lib/types.ts';
import { WORDS, type Language, type Words } from '../lib/words.ts';

type FreeType = FarmerPageData['free'][number];
const LANGUAGE = 'khetflow-language';

/** The farmer's whole app: what is booked, what is free, and one way to book it. */
export function FarmerApp({ user }: { user: User }) {
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem(LANGUAGE) === 'en' ? 'en' : 'hi',
  );
  const [booking, setBooking] = useState<FreeType | null>(null);
  const words = WORDS[language];
  const page = useQuery({
    queryKey: ['farmer-page'],
    queryFn: () => api.get<FarmerPageData>('/farmer-page'),
    // A new time after rain shows by itself.
    refetchInterval: 15_000,
  });
  const change = () => {
    const next = language === 'hi' ? 'en' : 'hi';
    localStorage.setItem(LANGUAGE, next);
    setLanguage(next);
  };
  return (
    <div lang={language}>
      <header className="border-line flex items-center justify-between gap-2 border-b px-4 py-2">
        <Brand />
        <span className="flex">
          <Button look="quiet" onClick={change}>
            {words.other}
          </Button>
          <Button look="quiet" onClick={logOut}>
            {words.logOut}
          </Button>
        </span>
      </header>
      <main className="mx-auto max-w-lg px-4 pt-5 pb-16">
        <Loaded query={page}>
          {(data) =>
            booking ? (
              <Book
                key={booking.id}
                {...{ data, words }}
                type={booking}
                onDone={() => setBooking(null)}
              />
            ) : (
              <Home {...{ data, words, user }} onBook={setBooking} />
            )
          }
        </Loaded>
      </main>
    </div>
  );
}

interface Props {
  data: FarmerPageData;
  words: Words;
}

function Home({
  data,
  words,
  user,
  onBook,
}: Props & { user: User; onBook: (t: FreeType) => void }) {
  return (
    <div className="space-y-8">
      <h1>{words.hello(user.name)}</h1>
      <section>
        <h2 className="mb-2">{words.yourWork}</h2>
        {data.bookings.length || data.tools.length ? (
          <ul className="space-y-3">
            {data.bookings.map((one) => (
              <BookingCard key={one.id} booking={one} words={words} />
            ))}
            {data.tools.map((tool) => {
              const late = tool.due_on < dayFromToday();
              return (
                <li key={tool.id} className="border-line rounded-xl border p-4">
                  <p className="flex items-center justify-between gap-3 text-lg font-semibold">
                    {words.machine(tool.code, tool.rental)} <Tag>{tool.tag}</Tag>
                  </p>
                  <p className="font-medium">{words.bringBack(tool.due_on)}</p>
                  {late && <p className="text-brick font-medium">{words.late}</p>}
                  <p className="text-soft">{words.deposit(tool.deposit_paise)}</p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="bg-shade rounded-lg px-4 py-3">{words.nothing}</p>
        )}
      </section>
      <section>
        <h2>{words.book}</h2>
        <p className="text-soft mb-2">{words.bookNote}</p>
        <ul className="space-y-2">
          {data.free.map((type) => {
            const isFree = type.unit === 'DAY' || !!type.firstFree;
            return (
              <li key={type.id}>
                <button
                  type="button"
                  onClick={() => onBook(type)}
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
      </section>
      {data.bill && (
        <section>
          <h2 className="mb-2">{words.bill}</h2>
          <ul className="border-line divide-line divide-y border-y">
            {data.bill.lines.map((line) => (
              <li key={line.id} className="flex justify-between gap-4 py-2">
                <span>
                  {words.machine(line.code, line.rental)}
                  <span className="text-soft">
                    , {words.onDay(line.finished_at ?? line.returned_at!)}
                  </span>
                </span>
                <span className="font-medium tabular-nums">{rupees(line.amount_paise)}</span>
              </li>
            ))}
          </ul>
          <Account bill={data.bill} words={words} />
        </section>
      )}
      {data.messages.length > 0 && (
        <section>
          <h2 className="mb-2">{words.messages}</h2>
          <ul className="space-y-3">
            {data.messages.map((message) => (
              <li key={message.id}>
                <Spoken body={message.body} words={words} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <CallOffice {...{ data, words }} />
    </div>
  );
}

/** What was charged, what was paid and what is left, so nobody has to ask. */
function Account({ bill, words }: { bill: NonNullable<FarmerPageData['bill']>; words: Words }) {
  const before = bill.others.reduce((sum, one) => sum + one.owed_paise, 0);
  const owed = bill.owed_paise + before;
  const rows = [
    [words.total, bill.charged_paise],
    [words.paid, bill.charged_paise - bill.owed_paise],
    ...(before ? ([[words.before, before]] as const) : []),
  ] as const;
  return (
    <div className="space-y-1 pt-2">
      {rows.map(([name, paise]) => (
        <p key={name} className="flex justify-between tabular-nums">
          {name} <span>{rupees(paise)}</span>
        </p>
      ))}
      <p className="flex justify-between text-xl font-semibold tabular-nums">
        {owed ? words.leftToPay : words.allPaid} <span>{owed ? rupees(owed) : ''}</span>
      </p>
      {owed > 0 && (
        <p className="text-soft">
          {bill.promised_on && bill.promised_on >= dayFromToday()
            ? words.promised(bill.promised_on)
            : words.billNote}
        </p>
      )}
    </div>
  );
}

const CallOffice = ({ data, words }: Props) =>
  data.office && (
    <a
      href={`tel:${data.office.phone}`}
      className={`${BIG} border-line hover:bg-shade flex items-center justify-center gap-2 rounded-lg border font-medium`}
    >
      <Phone className="size-5" aria-hidden /> {words.call}, {phoneNumber(data.office.phone)}
    </a>
  );

/** The phone reads the message out, for farmers who would rather listen. */
function Spoken({ body, words }: { body: string; words: Words }) {
  const listen = () => {
    const speech = new SpeechSynthesisUtterance(body);
    speech.lang = 'hi-IN';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  };
  return (
    <>
      <PhoneMessage body={body} />
      {'speechSynthesis' in window && (
        <Button look="quiet" onClick={listen}>
          <Volume2 className="size-5" aria-hidden /> {words.listen}
        </Button>
      )}
    </>
  );
}

function BookingCard(props: { booking: FarmerPageData['bookings'][number]; words: Words }) {
  const { booking, words } = props;
  const { visit } = booking;
  const [asking, setAsking] = useState(false);
  const cancel = useSave(
    () =>
      api.post(`/farmer-page/bookings/${booking.id}/cancel`, {
        reason: 'Cancelled by the farmer on their page',
      }),
    () => setAsking(false),
  );
  const started = visit?.status === 'STARTED';
  return (
    <li
      className={`rounded-xl border p-4 ${started ? 'border-leaf bg-leaf-light' : 'border-line'}`}
    >
      <p className="text-lg font-semibold">
        {booking.planned_start
          ? words.when(booking.planned_start)
          : words.collect(booking.wanted_from)}
      </p>
      <p className="font-medium">
        {words.machine(booking.code, booking.rental)}
        {booking.field && `, ${booking.field}, ${words.acres(booking.acres!)}`}
      </p>
      {started && <p className="text-leaf-dark font-medium">{words.working}</p>}
      {visit && (
        <p className="text-soft">
          {words.comes(visit.operator)},{' '}
          <a href={`tel:${visit.operator_phone}`} className="text-leaf tabular-nums">
            {phoneNumber(visit.operator_phone)}
          </a>
        </p>
      )}
      {booking.follow_up_of && <p className="text-soft">{words.after}</p>}
      {!started && (
        <Button look="quiet" className="mt-1 -ml-4" onClick={() => setAsking(true)}>
          {words.cancel}
        </Button>
      )}
      {asking && (
        <Dialog title={words.cancelAsk} onClose={() => setAsking(false)}>
          <div className="space-y-4">
            <p>{words.cancelNote}</p>
            {cancel.error && <ErrorNote error={{ message: words.failed }} />}
            <Button
              look="danger"
              className={BIG}
              busy={cancel.isPending}
              onClick={() => cancel.mutate(undefined)}
            >
              {words.yesCancel}
            </Button>
          </div>
        </Dialog>
      )}
    </li>
  );
}

function Book(props: Props & { type: FreeType; onDone: () => void }) {
  const { data, words, type, onDone } = props;
  const isTool = type.unit === 'DAY';
  const { values, set, change, errors, setErrors, check } = useForm({
    fieldId: data.fields[0]?.id ?? null,
    crop: usualCrop(dayFromToday()),
    day: dayFromToday(),
    until: dayFromToday(1),
  });
  const times = useTimes<OwnFreeDay>('/farmer-page/times', {
    rentalTypeId: isTool ? null : type.id,
    fieldId: values.fieldId,
  });
  const start = times.picked?.free?.start;
  const save = useSave((input: object) => api.post<BookingSaved>('/farmer-page/bookings', input));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(ownBookingInput, {
      ...values,
      rentalTypeId: type.id,
      ...(isTool ? { fieldId: null, crop: null } : { day: times.picked?.day, start, until: null }),
    });
    if (input)
      save.mutate(input, {
        onError: (error: ApiError) => {
          setErrors(error.fields);
          void times.query.refetch();
        },
      });
  };
  const name = words.machine(type.code, type.name);
  if (save.data)
    return (
      <div className="space-y-5">
        <p className="text-leaf-dark flex items-center gap-2 text-2xl font-semibold">
          <Check className="size-8" aria-hidden /> {words.booked}
        </p>
        <Spoken body={save.data.message} words={words} />
        <Button className={BIG} onClick={onDone}>
          {words.yourWork}
        </Button>
      </div>
    );
  return (
    <>
      <Button look="quiet" className="-ml-4" onClick={onDone}>
        <ArrowLeft className="size-5" aria-hidden /> {words.back}
      </Button>
      <h1>{name}</h1>
      <p className="text-soft mb-5">{words.price(type.rate_paise, type.unit)}</p>
      {!isTool && !data.fields.length ? (
        <div className="space-y-4">
          <p>{words.noField}</p>
          <CallOffice {...{ data, words }} />
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-6">
          {isTool ? (
            <>
              <ToolDays
                day={values.day}
                until={values.until}
                errors={errors}
                words={words.tool}
                onChange={change}
              />
              <p className="text-soft">{words.toolNote}</p>
            </>
          ) : (
            <>
              <Choices
                label={words.whichField}
                value={String(values.fieldId)}
                options={Object.fromEntries(
                  data.fields.map((field) => [
                    field.id,
                    `${field.name}, ${words.acres(field.area_acres)}`,
                  ]),
                )}
                onChange={(id) => set('fieldId', Number(id))}
              />
              <Choices
                label={words.crop}
                value={values.crop}
                options={words.crops}
                onChange={(crop) => set('crop', crop)}
              />
              <TimePicker times={times} words={words.times} />
            </>
          )}
          {save.error && (
            <ErrorNote
              error={{
                message:
                  save.error.code === 'TIME_TAKEN'
                    ? words.taken
                    : words === WORDS.en
                      ? save.error.message
                      : words.failed,
              }}
            />
          )}
          <Button type="submit" className={BIG} busy={save.isPending} disabled={!isTool && !start}>
            {words.bookThis(start)}
          </Button>
        </form>
      )}
    </>
  );
}
