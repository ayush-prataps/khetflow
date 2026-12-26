import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { day, dayAndTime, rupees, time, weekday } from '@shared/format.ts';
import { RENTAL_UNITS, type RentalUnit } from '@shared/labels.ts';
import { Brand } from '../components/Shell.tsx';
import { ButtonLink, Empty, Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { PublicPage } from '../lib/types.ts';

const when = (at: string) => `${weekday(at)} ${day(at)}, ${time(at)}`;

/** Open to everyone: what is free, and who comes when, so nobody has to take our word for it. */
export function FreePage() {
  const [address, setAddress] = useSearchParams();
  const rental = address.get('rental');
  const page = useQuery({
    queryKey: ['free', rental],
    queryFn: () => api.get<PublicPage>(`/free${rental ? `?rentalTypeId=${rental}` : ''}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  return (
    <>
      <header className="border-line flex items-center justify-between border-b px-4 py-2 sm:px-8">
        <Brand />
        <ButtonLink to="/" look="quiet">
          Log in
        </ButtonLink>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
        <PageHeader
          title="What is free"
          note="Log in with your phone and PIN to book, or call us."
        />
        <Loaded query={page}>
          {({ types, type, rows }) => (
            <>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {types.map((one) => (
                  <li key={one.id}>
                    <button
                      type="button"
                      aria-pressed={one.id === type.id}
                      onClick={() => setAddress({ rental: String(one.id) }, { replace: true })}
                      className="border-line hover:bg-shade aria-pressed:border-leaf aria-pressed:ring-leaf h-full w-full rounded-xl border px-4 py-3 text-left aria-pressed:ring-1"
                    >
                      <span className="block font-semibold">{one.name}</span>
                      <span className="text-leaf-dark block">
                        {one.unit === 'DAY'
                          ? one.toolsLeft
                            ? `${one.toolsLeft} left`
                            : 'None free now'
                          : one.firstFree
                            ? `From ${when(one.firstFree)}`
                            : 'Full for 7 days'}
                      </span>
                      <span className="text-soft block text-sm">
                        {rupees(one.rate_paise)} per {RENTAL_UNITS[one.unit as RentalUnit]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <h2 className="mt-8">{type.name}: who comes when</h2>
              <p className="text-soft mb-2">
                Whoever books first chooses first. Nobody is moved for someone else.
              </p>
              {rows.length ? (
                <ol className="border-line divide-line divide-y border-y">
                  {rows.map((row) => (
                    <li
                      key={row.token_no}
                      className="grid gap-x-4 py-2 sm:grid-cols-[12rem_1fr_auto]"
                    >
                      <span className="font-medium tabular-nums">
                        {row.planned_start
                          ? when(row.planned_start)
                          : row.turn
                            ? `Number ${row.turn} in line`
                            : `From ${weekday(row.wanted_from)} ${day(row.wanted_from)}`}
                      </span>
                      <span>
                        {row.farmer}, {row.village}
                      </span>
                      <span className="text-soft">Asked {dayAndTime(row.asked_at)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty title="No bookings for this." />
              )}
            </>
          )}
        </Loaded>
      </main>
    </>
  );
}
