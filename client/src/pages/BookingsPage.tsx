import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { acres, dayAndTime, dayRange } from '@shared/format.ts';
import { BOOKING_STATUS, type BookingStatus } from '@shared/labels.ts';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { RentalTabs } from '../components/RentalTabs.tsx';
import { Button, ButtonLink, Empty, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useLookups } from '../lib/hooks.ts';
import type { BookingList, BookingRow } from '../lib/types.ts';

const SHOWN: BookingStatus[] = ['WAITING', 'SCHEDULED'];

export function BookingsPage() {
  const [address, setAddress] = useSearchParams();
  const types = useLookups().data?.rentalTypes;
  const rentalTypeId =
    Number(address.get('rental')) || types?.find((type) => type.code === 'SEED_DRILL')?.id;
  const status = SHOWN.find((one) => one === address.get('status')) ?? 'WAITING';
  const [page, setPage] = useState(1);
  const show = (changes: Record<string, string>) => {
    setAddress({ ...Object.fromEntries(address), ...changes }, { replace: true });
    setPage(1);
  };
  const [cancelling, setCancelling] = useState<BookingRow | null>(null);
  const bookings = useQuery({
    queryKey: ['bookings', rentalTypeId, status, page],
    queryFn: () =>
      api.get<BookingList>(`/bookings?rentalTypeId=${rentalTypeId}&status=${status}&page=${page}`),
    enabled: !!rentalTypeId,
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Bookings"
        note="Whoever asked first picks first. A missed call counts from the time it rang."
      >
        <ButtonLink to={`/queue?rental=${rentalTypeId ?? ''}`} look="plain">
          Order everyone can see
        </ButtonLink>
        <ButtonLink to="/bookings/group" look="plain">
          Book for many families
        </ButtonLink>
      </PageHeader>
      <RentalTabs
        types={types ?? []}
        value={rentalTypeId}
        onChange={(id) => show({ rental: String(id) })}
      />
      <div className="my-3 flex gap-2">
        {SHOWN.map((one) => (
          <Button
            key={one}
            look={one === status ? 'primary' : 'plain'}
            aria-pressed={one === status}
            onClick={() => show({ status: one })}
          >
            {BOOKING_STATUS[one]}
          </Button>
        ))}
      </div>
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
              <Empty
                title={
                  status === 'WAITING' ? 'Nobody is waiting for this.' : 'Nothing is planned yet.'
                }
              />
            </div>
          )
        }
      </Loaded>
      {cancelling && (
        <ReasonDialog
          title={`Cancel booking ${cancelling.token_no}?`}
          note={`${cancelling.farmer} loses this ${cancelling.planned_start ? 'planned time' : 'place in the queue'}. No message is sent, so please tell them by phone.`}
          examples={['Farmer asked to cancel', 'Hired from someone else', 'Booked twice']}
          action="Cancel booking"
          save={(reason) => api.post(`/bookings/${cancelling.id}/cancel`, { reason })}
          onClose={() => setCancelling(null)}
        />
      )}
    </>
  );
}

const BookingItem = ({ booking, onCancel }: { booking: BookingRow; onCancel: () => void }) => (
  <li className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-x-3 py-3 md:grid-cols-[2.5rem_1.3fr_1.3fr_1fr_auto]">
    <span className="text-leaf text-xl font-semibold tabular-nums">
      {booking.planned_start ? '' : booking.turn}
    </span>
    <div>
      <Link to={`/farmers/${booking.farmer_id}`} className="font-medium hover:underline">
        {booking.farmer}
      </Link>
      <p className="text-soft">
        {booking.village}, booking {booking.token_no}
      </p>
    </div>
    <p className="col-start-2 md:col-start-auto">
      {booking.field && `${booking.field}, ${acres(booking.acres!)}. `}
      <span className="whitespace-nowrap">
        Needed {dayRange(booking.wanted_from, booking.wanted_to)}
      </span>
    </p>
    {booking.planned_start ? (
      <p className="col-start-2 font-medium md:col-start-auto">
        {dayAndTime(booking.planned_start)}
      </p>
    ) : (
      <p className="text-soft col-start-2 md:col-start-auto">
        Asked {dayAndTime(booking.asked_at)}
      </p>
    )}
    <Button
      look="quiet"
      onClick={onCancel}
      className="col-start-3 row-start-1 md:col-start-auto md:row-start-auto"
    >
      Cancel
    </Button>
  </li>
);
