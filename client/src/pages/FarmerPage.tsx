import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { acres, dayAndTime, dayRange, phoneNumber, rupees } from '@shared/format.ts';
import { AREA_UNITS, bookingStatus, type BookingStatus } from '@shared/labels.ts';
import { FarmerForm, FieldForm } from '../components/FarmerForm.tsx';
import { Dialog } from '../components/form.tsx';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import {
  Button,
  ButtonLink,
  Empty,
  ErrorNote,
  Loaded,
  PageHeader,
  PhoneMessage,
  Tag,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useSave } from '../lib/hooks.ts';
import type { FarmerDetail, FarmerField } from '../lib/types.ts';

const BOOKING_TONES = {
  WAITING: 'wait',
  SCHEDULED: 'good',
  DONE: 'good',
  CANCELLED: 'calm',
} as const;

type Booking = FarmerDetail['bookings'][number];
/** Work that has begun, or a tool that is already out, can no longer be cancelled. */
const isOpen = (booking: Booking) =>
  !booking.tool_out && ['WAITING', 'SCHEDULED'].includes(booking.status);

export function FarmerPage() {
  const { id } = useParams();
  const [editing, setEditing] = useState<'farmer' | 'new field' | 'pin' | FarmerField | null>(null);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const query = useQuery({
    queryKey: ['farmers', id],
    queryFn: () => api.get<FarmerDetail>(`/farmers/${id}`),
  });
  const close = () => setEditing(null);
  return (
    <Loaded query={query}>
      {(farmer) => (
        <>
          <PageHeader
            title={farmer.name}
            note={
              <>
                {farmer.village}, {phoneNumber(farmer.phone)}
                {farmer.group && `, ${farmer.group}`}
              </>
            }
          >
            <Button look="plain" onClick={() => setEditing('farmer')}>
              Change details
            </Button>
            <Button look="plain" onClick={() => setEditing('pin')}>
              <KeyRound className="size-4" aria-hidden />{' '}
              {farmer.has_pin ? 'New PIN' : 'Give a PIN'}
            </Button>
            <ButtonLink to={`/book?farmer=${farmer.id}`}>New booking</ButtonLink>
          </PageHeader>
          <div className="grid gap-10 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-10">
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h2>Fields</h2>
                  <Button look="quiet" onClick={() => setEditing('new field')}>
                    Add field
                  </Button>
                </div>
                {farmer.fields.length ? (
                  <ul className="border-line divide-line divide-y border-y">
                    {farmer.fields.map((field) => (
                      <li key={field.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-medium">{field.name}</p>
                          <p className="text-soft">
                            {field.village}. Told as {field.said_value}{' '}
                            {AREA_UNITS[field.said_unit as keyof typeof AREA_UNITS]}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium tabular-nums">
                            {acres(field.area_acres)}
                          </span>
                          <Button look="quiet" onClick={() => setEditing(field)}>
                            Change
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No field saved yet.">Add one before booking a machine.</Empty>
                )}
              </section>
              {farmer.bills.length > 0 && (
                <section>
                  <h2 className="mb-2">Bills</h2>
                  <ul className="border-line divide-line divide-y border-y">
                    {farmer.bills.map((bill) => (
                      <li key={bill.id}>
                        <Link
                          to={`/bills/${bill.id}`}
                          className="hover:bg-shade flex justify-between gap-4 py-3"
                        >
                          <span className="font-medium">
                            Bill {bill.id}, {bill.season}
                          </span>
                          <span className="tabular-nums">
                            {bill.owed_paise
                              ? `${rupees(bill.owed_paise)} left of ${rupees(bill.charged_paise)}`
                              : `${rupees(bill.charged_paise)}, paid`}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h2 className="mb-2">Bookings</h2>
                {farmer.bookings.length ? (
                  <ul className="border-line divide-line divide-y border-y">
                    {farmer.bookings.map((booking) => (
                      <li key={booking.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-medium">
                            {booking.token_no}.{' '}
                            {booking.job_id && booking.status === 'DONE' ? (
                              <Link to={`/jobs/${booking.job_id}`} className="hover:underline">
                                {booking.rental}
                              </Link>
                            ) : (
                              booking.rental
                            )}
                          </p>
                          <p className="text-soft">
                            {booking.field && `${booking.field}, ${acres(booking.acres!)}. `}
                            {booking.planned_start
                              ? dayAndTime(booking.planned_start)
                              : dayRange(booking.wanted_from, booking.wanted_to)}
                            {booking.follow_up_of && '. Booked by itself after the work before'}
                          </p>
                          {booking.cancelled_reason && <p>{booking.cancelled_reason}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                          {isOpen(booking) && (
                            <Button look="quiet" onClick={() => setCancelling(booking)}>
                              Cancel
                            </Button>
                          )}
                          <Tag tone={BOOKING_TONES[booking.status as BookingStatus]}>
                            {bookingStatus(booking.status as BookingStatus, booking.unit)}
                          </Tag>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No bookings yet." />
                )}
              </section>
            </div>
            <section>
              <h2 className="mb-2">Messages sent</h2>
              {farmer.messages.length ? (
                <ul className="space-y-4">
                  {farmer.messages.map((message) => (
                    <li key={message.id}>
                      <PhoneMessage body={message.body} />
                      <p className="text-soft mt-1 text-sm">
                        {dayAndTime(message.created_at)}, simulated
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No messages yet." />
              )}
            </section>
          </div>
          {editing === 'farmer' && (
            <Dialog title="Change details" onClose={close}>
              <FarmerForm farmer={farmer} onSaved={close} />
            </Dialog>
          )}
          {editing === 'pin' && <PinDialog farmer={farmer} onClose={close} />}
          {cancelling && (
            <ReasonDialog
              title={`Cancel ${cancelling.rental}?`}
              note="The time becomes free for the next caller. The reason is kept."
              examples={[
                'Farmer does not need it',
                'Field is not ready',
                'Hired from someone else',
              ]}
              action="Cancel booking"
              save={(reason) => api.post(`/bookings/${cancelling.id}/cancel`, { reason })}
              onClose={() => setCancelling(null)}
            />
          )}
          {editing && editing !== 'farmer' && editing !== 'pin' && (
            <Dialog title={editing === 'new field' ? 'Add field' : 'Change field'} onClose={close}>
              <FieldForm
                farmer={farmer}
                field={editing === 'new field' ? undefined : editing}
                onSaved={close}
              />
            </Dialog>
          )}
        </>
      )}
    </Loaded>
  );
}

/** Shown once and never stored as text, so a forgotten PIN is replaced, not looked up. */
function PinDialog({ farmer, onClose }: { farmer: FarmerDetail; onClose: () => void }) {
  const make = useSave(() => api.post<{ pin: string }>(`/farmers/${farmer.id}/pin`));
  return (
    <Dialog title={`PIN for ${farmer.name}`} onClose={onClose}>
      <div className="space-y-4">
        {make.data ? (
          <>
            <p className="text-center text-5xl font-semibold tracking-widest tabular-nums">
              {make.data.pin}
            </p>
            <p>
              Tell it to {farmer.name} now. They log in with {phoneNumber(farmer.phone)} and this
              PIN. It is not shown again.
            </p>
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <p>
              With a PIN, {farmer.name} can see what is free, book, and check the bill on their own
              phone.
              {farmer.has_pin && ' A new PIN replaces the old one.'}
            </p>
            <ErrorNote error={make.error} />
            <Button busy={make.isPending} onClick={() => make.mutate(undefined)}>
              Make a PIN
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
