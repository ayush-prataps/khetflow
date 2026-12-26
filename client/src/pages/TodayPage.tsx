import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { acres, count, day } from '@shared/format.ts';
import { QuickRequest } from '../components/QuickRequest.tsx';
import { RequestItem } from '../components/RequestItem.tsx';
import { Empty, Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { TodayView } from '../lib/types.ts';

export function TodayPage() {
  const today = useQuery({ queryKey: ['today'], queryFn: () => api.get<TodayView>('/today') });
  const booked = today.data?.booked;
  return (
    <>
      <PageHeader
        title={`Today, ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}
        note={
          booked &&
          (booked.bookings
            ? `${count(booked.bookings, 'booking')} made today for ${count(booked.farmers, 'farmer')}, ${acres(booked.acres)}`
            : 'No bookings made yet today')
        }
      />
      <QuickRequest />
      <div className="mt-8 grid gap-10 xl:grid-cols-[3fr_2fr]">
        <section>
          <div className="flex items-baseline justify-between">
            <h2>Waiting for an answer</h2>
            <Link to="/requests" className="text-leaf font-medium">
              See all requests
            </Link>
          </div>
          <Loaded query={today}>
            {({ requests, openRequests }) =>
              requests.length ? (
                <>
                  <ul>
                    {requests.map((request) => (
                      <RequestItem key={request.id} request={request} />
                    ))}
                  </ul>
                  {openRequests > requests.length && (
                    <p className="text-soft mt-3">
                      and {openRequests - requests.length} more, longest wait first
                    </p>
                  )}
                </>
              ) : (
                <div className="mt-3">
                  <Empty title="Nobody is waiting.">
                    New calls and missed calls appear here by themselves.
                  </Empty>
                </div>
              )
            }
          </Loaded>
        </section>
        <section>
          <h2>Waiting for a machine</h2>
          <Loaded query={today}>
            {({ waiting }) => (
              <table className="mt-2 w-full">
                <thead className="text-soft text-left text-sm">
                  <tr>
                    <th className="py-2 font-normal">Machine or tool</th>
                    <th className="py-2 text-right font-normal">Bookings</th>
                    <th className="py-2 text-right font-normal">Acres</th>
                    <th className="py-2 text-right font-normal">First needed</th>
                  </tr>
                </thead>
                <tbody>
                  {waiting.map((line) => (
                    <tr key={line.id} className="border-line border-t">
                      <td className="py-3">
                        <Link
                          to={`/bookings?rental=${line.id}`}
                          className="font-medium hover:underline"
                        >
                          {line.name}
                        </Link>
                      </td>
                      <td className="py-3 text-right tabular-nums">{line.bookings}</td>
                      <td className="py-3 text-right tabular-nums">
                        {line.unit === 'DAY' ? '' : line.acres}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {line.first_wanted ? day(line.first_wanted) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Loaded>
        </section>
      </div>
    </>
  );
}
