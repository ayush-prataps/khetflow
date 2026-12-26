import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { acres, dayAndTime, dayRange } from '@shared/format.ts';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { Button, ButtonLink, Empty, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useLookups } from '../lib/hooks.ts';
import type { BookingList, BookingRow } from '../lib/types.ts';

export function BookingsPage() {
  const [address, setAddress] = useSearchParams();
  const types = useLookups().data?.rentalTypes;
  const rentalTypeId =
    Number(address.get('rental')) || types?.find((type) => type.code === 'SEED_DRILL')?.id;
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<BookingRow | null>(null);
  const bookings = useQuery({
    queryKey: ['bookings', rentalTypeId, page],
    queryFn: () => api.get<BookingList>(`/bookings?rentalTypeId=${rentalTypeId}&page=${page}`),
    enabled: !!rentalTypeId,
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Bookings"
        note="Whoever asked first picks first. A missed call counts from the time it rang."
      >
        <ButtonLink to="/bookings/group" look="plain">
          Book for many families
        </ButtonLink>
      </PageHeader>
      <div
        role="tablist"
        aria-label="Machine or tool"
        className="border-line mb-2 flex gap-1 overflow-x-auto border-b"
      >
        {types?.map((type) => (
          <button
            key={type.id}
            type="button"
            role="tab"
            aria-selected={type.id === rentalTypeId}
            onClick={() => {
              setAddress({ rental: String(type.id) }, { replace: true });
              setPage(1);
            }}
            className="aria-selected:border-leaf aria-selected:text-leaf-dark text-soft min-h-11 border-b-2 border-transparent px-3 whitespace-nowrap aria-selected:font-medium"
          >
            {type.name}
          </button>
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
              <Empty title="Nobody is waiting for this." />
            </div>
          )
        }
      </Loaded>
      {cancelling && (
        <ReasonDialog
          title={`Cancel booking ${cancelling.token_no}?`}
          note={`${cancelling.farmer} loses this place in the queue. No message is sent, so please tell them by phone.`}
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
    <span className="text-leaf text-xl font-semibold tabular-nums">{booking.turn}</span>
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
    <p className="text-soft col-start-2 md:col-start-auto">Asked {dayAndTime(booking.asked_at)}</p>
    <Button
      look="quiet"
      onClick={onCancel}
      className="col-start-3 row-start-1 md:col-start-auto md:row-start-auto"
    >
      Cancel
    </Button>
  </li>
);
