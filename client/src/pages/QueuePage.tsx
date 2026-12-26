import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { count, dayAndTime, dayRange } from '@shared/format.ts';
import { RentalTabs } from '../components/RentalTabs.tsx';
import { Brand } from '../components/Shell.tsx';
import { ButtonLink, Empty, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { PublicQueue } from '../lib/types.ts';

/** The booking order, open to everyone, so nobody has to take our word for it. */
export function QueuePage() {
  const [address, setAddress] = useSearchParams();
  const rental = address.get('rental');
  const queue = useQuery({
    queryKey: ['queue', rental],
    queryFn: () => api.get<PublicQueue>(`/queue${rental ? `?rentalTypeId=${rental}` : ''}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  return (
    <>
      <header className="border-line flex items-center justify-between border-b px-4 py-2 sm:px-8">
        <Brand />
        <ButtonLink to="/" look="quiet">
          For staff
        </ButtonLink>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
        <PageHeader
          title="Booking order"
          note="Whoever asked first picks first. A missed call counts from the time it rang. Nobody can be moved up."
        />
        <Loaded query={queue}>
          {({ types, type, rows }) => (
            <>
              <RentalTabs
                types={types}
                value={type.id}
                onChange={(id) => setAddress({ rental: String(id) }, { replace: true })}
              />
              {rows.length ? (
                <>
                  <p className="text-soft py-2">
                    {count(rows.filter((row) => !row.planned_start).length, 'farmer')} waiting,{' '}
                    {count(rows.filter((row) => row.planned_start).length, 'farmer')} with a time
                  </p>
                  <ol className="border-line divide-line divide-y border-t">
                    {rows.map((row) => (
                      <li
                        key={row.token_no}
                        className="grid grid-cols-[2.5rem_1fr] items-center gap-x-3 py-3 sm:grid-cols-[2.5rem_1.2fr_1fr_auto]"
                      >
                        <span className="text-leaf text-xl font-semibold tabular-nums">
                          {row.planned_start ? '' : row.turn}
                        </span>
                        <div>
                          <p className="font-medium">{row.farmer}</p>
                          <p className="text-soft">
                            {row.village}, booking {row.token_no}
                          </p>
                        </div>
                        <p className="text-soft col-start-2 sm:col-start-auto">
                          Asked {dayAndTime(row.asked_at)}
                        </p>
                        <p className="col-start-2 sm:col-start-auto sm:text-right">
                          {row.planned_start ? (
                            <Tag tone="good">{dayAndTime(row.planned_start)}</Tag>
                          ) : (
                            <Tag tone="wait">Wants {dayRange(row.wanted_from, row.wanted_to)}</Tag>
                          )}
                        </p>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <div className="mt-4">
                  <Empty title="Nobody is waiting for this." />
                </div>
              )}
            </>
          )}
        </Loaded>
      </main>
    </>
  );
}
