import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { count, dayAndTime, hours, litres } from '@shared/format.ts';
import { Empty, Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { DieselWeek } from '../lib/types.ts';

/** Answers "where did the diesel go": per machine first, then every fill with its job. */
export function DieselPage() {
  const week = useQuery({
    queryKey: ['diesel'],
    queryFn: () => api.get<DieselWeek>('/diesel'),
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHeader
        title="Diesel"
        note="The last 7 days. Every fill is saved with its machine and its job."
      />
      <Loaded query={week}>
        {({ machines, fills }) => {
          const used = machines.filter((one) => one.litres > 0 || one.hours > 0);
          if (!used.length)
            return (
              <Empty title="No diesel in the last 7 days.">
                Operators add it on their phone, on the job sheet.
              </Empty>
            );
          return (
            <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
              <section>
                <h2>By machine</h2>
                <ul className="border-line divide-line mt-2 divide-y border-y">
                  {used.map((one) => (
                    <li key={one.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
                      <span className="font-medium">{one.code}</span>
                      <span className="text-right font-semibold tabular-nums">
                        {perHour(one.litres, one.hours)}
                      </span>
                      <span className="text-soft col-span-2">
                        {litres(one.litres)} in {count(one.fills, 'fill')}, engine ran{' '}
                        {hours(one.hours)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-soft mt-2">
                  A machine that uses much more per hour than the others is worth a look.
                </p>
              </section>
              <section>
                <h2>Every fill</h2>
                <ul className="border-line divide-line mt-2 divide-y border-y">
                  {fills.map((fill) => (
                    <li key={fill.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
                      <span className="font-medium">
                        {litres(fill.litres)} in {fill.code}
                      </span>
                      <span className="text-soft text-right">{dayAndTime(fill.filled_at)}</span>
                      <span className="text-soft col-span-2">
                        By {fill.operator}, for{' '}
                        <Link to={`/jobs/${fill.job_id}`} className="text-leaf font-medium">
                          {fill.farmer}, {fill.village}
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

function perHour(used: number, engineHours: number) {
  if (!engineHours) return 'No finished job yet';
  if (!used) return 'No diesel added';
  return `${litres(Number((used / engineHours).toFixed(1)))} an hour`;
}
