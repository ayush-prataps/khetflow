import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { phoneNumber, rupees } from '@shared/format.ts';
import { FarmerBook } from '../components/FarmerBook.tsx';
import { Back, CallOffice, Spoken } from '../components/FarmerPieces.tsx';
import { Dialog } from '../components/form.tsx';
import { Brand, logOut } from '../components/Shell.tsx';
import { BIG, Button, ErrorNote, Loaded, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useSave } from '../lib/hooks.ts';
import type { FarmerPageData, User } from '../lib/types.ts';
import { WORDS, type Language, type Words } from '../lib/words.ts';

const LANGUAGE = 'khetflow-language';
type Screen = 'book' | 'bill' | 'messages';

/** The farmer's whole app. One thing on each screen, and the phone's back button works. */
export function FarmerApp({ user }: { user: User }) {
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem(LANGUAGE) === 'en' ? 'en' : 'hi',
  );
  const [address, setAddress] = useSearchParams();
  const show = address.get('show') as Screen | null;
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
  const home = () => setAddress({});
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
            show === 'book' ? (
              <FarmerBook {...{ data, words }} onDone={home} />
            ) : show === 'bill' ? (
              <Bill {...{ data, words }} onBack={home} />
            ) : show === 'messages' ? (
              <Messages {...{ data, words }} onBack={home} />
            ) : (
              <Home {...{ data, words, user }} onOpen={(next) => setAddress({ show: next })} />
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

/** What comes next, and one big button. Bill and messages are one tap away. */
function Home({
  data,
  words,
  user,
  onOpen,
}: Props & { user: User; onOpen: (screen: Screen) => void }) {
  const owed = data.bill ? leftToPay(data.bill) : 0;
  return (
    <div className="space-y-7">
      <h1>{words.hello(user.name)}</h1>
      <Button className={BIG} onClick={() => onOpen('book')}>
        <Plus className="size-6" aria-hidden /> {words.book}
      </Button>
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
      <ul className="border-line divide-line divide-y border-y">
        {data.bill && (
          <LinkRow
            name={words.bill}
            note={owed ? `${words.leftToPay} ${rupees(owed)}` : words.allPaid}
            onOpen={() => onOpen('bill')}
          />
        )}
        {data.messages.length > 0 && (
          <LinkRow name={words.messages} note="" onOpen={() => onOpen('messages')} />
        )}
      </ul>
      <CallOffice {...{ data, words }} />
    </div>
  );
}

const LinkRow = (props: { name: string; note: string; onOpen: () => void }) => (
  <li>
    <button
      type="button"
      onClick={props.onOpen}
      className="hover:bg-shade flex min-h-14 w-full items-center gap-3 text-left"
    >
      <span className="flex-1 text-lg font-medium">{props.name}</span>
      <span className="tabular-nums">{props.note}</span>
      <ChevronRight className="text-soft size-5" aria-hidden />
    </button>
  </li>
);

function Bill({ data, words, onBack }: Props & { onBack: () => void }) {
  return (
    <div>
      <Back words={words} onBack={onBack} />
      <h1 className="mb-4">{words.bill}</h1>
      {data.bill && (
        <>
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
        </>
      )}
    </div>
  );
}

function Messages({ data, words, onBack }: Props & { onBack: () => void }) {
  return (
    <div>
      <Back words={words} onBack={onBack} />
      <h1 className="mb-4">{words.messages}</h1>
      <ul className="space-y-3">
        {data.messages.map((message) => (
          <li key={message.id}>
            <Spoken body={message.body} words={words} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** This bill and whatever is left from the ones before. */
const leftToPay = (bill: NonNullable<FarmerPageData['bill']>) =>
  bill.owed_paise + bill.others.reduce((sum, one) => sum + one.owed_paise, 0);

/** What was charged, what was paid and what is left, so nobody has to ask. */
function Account({ bill, words }: { bill: NonNullable<FarmerPageData['bill']>; words: Words }) {
  const before = bill.others.reduce((sum, one) => sum + one.owed_paise, 0);
  const owed = leftToPay(bill);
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
