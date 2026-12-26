import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { acres, day, dayAndTime, dayRange } from '@shared/format.ts';
import { BOOKING_LISTS, JOB_STATUS, type BookingListName } from '@shared/labels.ts';
import { dayOf, PLAN_AHEAD_DAYS, timeGivenFrom } from '@shared/plan.ts';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { Button, ButtonLink, Empty, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, GIVE_TIMES, useLookups, useToday } from '../lib/hooks.ts';
import type { BookingList, BookingRow } from '../lib/types.ts';

const LISTS = Object.keys(BOOKING_LISTS) as BookingListName[];
const ALL_MACHINES = { id: 0, name: 'All machines' };

/** Every booking, split by the one thing that matters next: does it have a time yet? */
export function BookingsPage() {
  const [address, setAddress] = useSearchParams();
  const types = useLookups().data?.rentalTypes ?? [];
  const rentalTypeId = Number(address.get('rental')) || ALL_MACHINES.id;
  const isTool = types.find((type) => type.id === rentalTypeId)?.unit === 'DAY';
  // Tools are collected from the office, so they have one list and no times.
  const list = (!isTool && LISTS.find((one) => one === address.get('list'))) || 'NEEDS_TIME';
  const [page, setPage] = useState(1);
  const show = (changes: Record<string, string>) => {
    setAddress({ ...Object.fromEntries(address), ...changes }, { replace: true });
    setPage(1);
  };
  const [cancelling, setCancelling] = useState<BookingRow | null>(null);
  const needTime = useToday().data?.needTime.now ?? 0;
  const bookings = useQuery({
    queryKey: ['bookings', rentalTypeId, list, page],
    queryFn: () =>
      api.get<BookingList>(
        `/bookings?list=${list}&page=${page}${rentalTypeId ? `&rentalTypeId=${rentalTypeId}` : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Bookings" note="Whoever asked first gets a time first.">
        <ButtonLink to={`/queue${rentalTypeId ? `?rental=${rentalTypeId}` : ''}`} look="plain">
          Order everyone can see
        </ButtonLink>
        <ButtonLink to="/bookings/group" look="plain">
          Book for many families
        </ButtonLink>
        {needTime > 0 && <ButtonLink to={GIVE_TIMES}>Give {needTime} a time</ButtonLink>}
      </PageHeader>
      <Tabs
        label="Machine or tool"
        tabs={[ALL_MACHINES, ...types]}
        value={rentalTypeId}
        onChange={(id) => show({ rental: String(id) })}
      />
      {!isTool && (
        <div className="my-3 flex flex-wrap gap-2">
          {LISTS.map((one) => (
            <Button
              key={one}
              look="plain"
              className="aria-pressed:border-leaf aria-pressed:bg-leaf-light aria-pressed:text-leaf-dark"
              aria-pressed={one === list}
              onClick={() => show({ list: one })}
            >
              {BOOKING_LISTS[one]}
              <span className="tabular-nums">{bookings.data?.totals[one]}</span>
            </Button>
          ))}
        </div>
      )}
      <Loaded query={bookings}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <>
              <ol className="divide-line divide-y">
                {rows.map((booking) => (
                  <BookingItem
                    key={booking.id}
                    booking={booking}
                    onCancel={() => setCancelling(booking)}
                  />
                ))}
              </ol>
              <Pager {...{ page, pageSize, total, onPage: setPage }} />
            </>
          ) : (
            <div className="mt-4">
              <Empty title={isTool ? 'No bookings for this.' : EMPTY[list]} />
            </div>
          )
        }
      </Loaded>
      {cancelling && (
        <ReasonDialog
          title={`Cancel booking ${cancelling.token_no}?`}
          note={`${cancelling.farmer} loses this ${cancelling.planned_start ? 'time' : 'turn'}. No message is sent, so please tell them by phone.`}
          examples={['Farmer asked to cancel', 'Hired from someone else', 'Booked twice']}
          action="Cancel booking"
          save={(reason) => api.post(`/bookings/${cancelling.id}/cancel`, { reason })}
          onClose={() => setCancelling(null)}
        />
      )}
    </>
  );
}

const EMPTY = {
  NEEDS_TIME: `Every booking for the next ${PLAN_AHEAD_DAYS} days has a time.`,
  LATER: 'No bookings for later.',
  HAS_TIME: 'No booking has a time yet.',
  DONE: 'No job is finished yet.',
};

function BookingItem({ booking, onCancel }: { booking: BookingRow; onCancel: () => void }) {
  const { planned_start: start, job_status: status } = booking;
  const timeFrom = timeGivenFrom(booking.unit, booking.wanted_from);
  const tooEarly = !start && !!timeFrom && timeFrom > dayFromToday();
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3 md:grid-cols-[1.1fr_1.3fr_1.1fr_auto]">
      <div>
        <Link to={`/farmers/${booking.farmer_id}`} className="font-medium hover:underline">
          {booking.farmer}
        </Link>
        <p className="text-soft">
          {booking.village}, booking {booking.token_no}
        </p>
      </div>
      <div className="col-start-1 md:col-start-auto">
        <p>
          {booking.rental}
          {!start && `, turn ${booking.turn}`}
        </p>
        {booking.field && (
          <p className="text-soft">
            {booking.field}, {acres(booking.acres!)}
          </p>
        )}
      </div>
      <div className="col-start-1 md:col-start-auto">
        {booking.finished_at ? (
          <p className="font-medium">Finished {dayAndTime(booking.finished_at)}</p>
        ) : start ? (
          <Link to={`/plan?day=${dayOf(start)}`} className="font-medium hover:underline">
            {dayAndTime(start)}
          </Link>
        ) : (
          <p>Needed {dayRange(booking.wanted_from, booking.wanted_to)}</p>
        )}
        <p className="text-soft">
          {status === 'STARTED' || status === 'HELD'
            ? JOB_STATUS[status]
            : tooEarly
              ? `Can be given a time from ${day(timeFrom)}`
              : `Asked ${dayAndTime(booking.asked_at)}`}
        </p>
      </div>
      <div className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
        {booking.finished_at ? (
          <ButtonLink to={`/jobs/${booking.job_id}`} look="quiet">
            Open
          </ButtonLink>
        ) : (
          status !== 'STARTED' && (
            <Button look="quiet" onClick={onCancel}>
              Cancel
            </Button>
          )
        )}
      </div>
    </li>
  );
}
