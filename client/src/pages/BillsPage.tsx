import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { acres, count, day, dayAndTime, hours, phoneNumber, rupees } from '@shared/format.ts';
import { ANSWERS, RENTAL_UNITS } from '@shared/labels.ts';
import { BackLink, ButtonLink, Empty, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { Bill, BillList, HeldJob } from '../lib/types.ts';

/** Finished jobs the farmer has not agreed to, then every bill. */
export function BillsPage() {
  const [page, setPage] = useState(1);
  const held = useQuery({
    queryKey: ['held'],
    queryFn: () => api.get<HeldJob[]>('/jobs/held'),
    refetchInterval: 30_000,
  });
  const bills = useQuery({
    queryKey: ['bills', page],
    queryFn: () => api.get<BillList>(`/bills?page=${page}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHeader
        title="Bills"
        note="Made from what the operator recorded and the farmer signed. Nobody types an amount."
      />
      {!!held.data?.length && (
        <section className="mb-8">
          <h2>To settle</h2>
          <ul className="border-line divide-line mt-2 divide-y border-y">
            {held.data.map((job) => (
              <HeldRow key={job.id} job={job} />
            ))}
          </ul>
        </section>
      )}
      <Loaded query={bills}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <section>
              <h2>All bills</h2>
              <ul className="border-line divide-line mt-2 divide-y border-y">
                {rows.map((bill) => (
                  <li key={bill.id}>
                    <Link
                      to={`/bills/${bill.id}`}
                      className="hover:bg-shade -mx-2 grid grid-cols-[1fr_auto] gap-x-4 rounded-lg px-2 py-3"
                    >
                      <span className="font-medium">{bill.farmer}</span>
                      <span className="text-right font-semibold tabular-nums">
                        {rupees(bill.total_paise)}
                      </span>
                      <span className="text-soft">
                        {bill.village}, bill {bill.id}
                      </span>
                      <span className="text-soft text-right">
                        {count(bill.jobs, 'job')}, {bill.season}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager {...{ page, pageSize, total, onPage: setPage }} />
            </section>
          ) : (
            <Empty title="No bills yet.">
              A bill appears when an operator finishes a job and the farmer signs.
            </Empty>
          )
        }
      </Loaded>
    </>
  );
}

const HeldRow = ({ job }: { job: HeldJob }) => (
  <li className="grid grid-cols-[1fr_auto] items-center gap-4 py-3">
    <div>
      <p className="font-medium">
        {job.farmer}, {job.village}
      </p>
      <p>
        {ANSWERS[job.answer]}
        {job.note && `: "${job.note}"`}
      </p>
      <p className="text-soft">
        {job.rental}, finished {dayAndTime(job.finished_at!)}. Shown{' '}
        {rupees(job.shown_amount_paise)}
      </p>
    </div>
    <ButtonLink to={`/jobs/${job.id}`}>Settle</ButtonLink>
  </li>
);

/** One farmer's bill for one season, a line for each job. */
export function BillPage() {
  const { id } = useParams();
  const bill = useQuery({
    queryKey: ['bill', id],
    queryFn: () => api.get<Bill>(`/bills/${id}`),
  });
  return (
    <>
      <BackLink to="/bills">Bills</BackLink>
      <Loaded query={bill}>
        {(shown) => (
          <>
            <PageHeader
              title={`Bill ${shown.id} for ${shown.farmer}`}
              note={`${shown.village}, ${phoneNumber(shown.phone)}. ${shown.season}`}
            >
              <ButtonLink to={`/farmers/${shown.farmer_id}`} look="plain">
                Open farmer
              </ButtonLink>
            </PageHeader>
            <ul className="border-line divide-line divide-y border-y">
              {shown.lines.map((line) => (
                <BillLine key={line.id} line={line} />
              ))}
            </ul>
            <p className="flex justify-between py-4 text-xl font-semibold">
              Total <span className="tabular-nums">{rupees(shown.total_paise)}</span>
            </p>
          </>
        )}
      </Loaded>
    </>
  );
}

function BillLine({ line }: { line: Bill['lines'][number] }) {
  const byHour = line.unit === 'HOUR';
  return (
    <li className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
      <div>
        <p className="font-medium">
          {line.rental}, {line.field}
        </p>
        <p className="text-soft">
          {day(line.finished_at!)}. Engine ran {hours(line.engine_hours)}, {acres(line.area_acres!)}
        </p>
        {!!line.stuck_hours && (
          <p>
            Stuck for {hours(line.stuck_hours)}
            {byHour ? ', not charged' : ''}
          </p>
        )}
        <Link
          to={`/jobs/${line.job_id}`}
          className="text-leaf inline-flex min-h-8 items-center font-medium"
        >
          Photo and signature
        </Link>
      </div>
      <div className="text-right tabular-nums">
        <p className="font-semibold">{rupees(line.amount_paise)}</p>
        <p className="text-soft">
          {byHour ? hours(line.quantity) : acres(line.quantity)} × {rupees(line.rate_paise)}
        </p>
        <p className="sr-only">per {RENTAL_UNITS[line.unit]}</p>
      </div>
    </li>
  );
}
