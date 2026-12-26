import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { acres, dayAndTime, dayRange, phoneNumber } from '@shared/format.ts';
import { AREA_UNITS, bookingStatus, type BookingStatus } from '@shared/labels.ts';
import { FarmerForm, FieldForm } from '../components/FarmerForm.tsx';
import { Dialog } from '../components/form.tsx';
import {
  Button,
  ButtonLink,
  Empty,
  Loaded,
  PageHeader,
  PhoneMessage,
  Tag,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { FarmerDetail, FarmerField } from '../lib/types.ts';

const BOOKING_TONES = {
  WAITING: 'wait',
  SCHEDULED: 'good',
  DONE: 'good',
  CANCELLED: 'calm',
} as const;

export function FarmerPage() {
  const { id } = useParams();
  const [editing, setEditing] = useState<'farmer' | 'new field' | FarmerField | null>(null);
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
            <ButtonLink to={`/bookings/new?farmer=${farmer.id}`}>New booking</ButtonLink>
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
              <section>
                <h2 className="mb-2">Bookings</h2>
                {farmer.bookings.length ? (
                  <ul className="border-line divide-line divide-y border-y">
                    {farmer.bookings.map((booking) => (
                      <li key={booking.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-medium">
                            {booking.token_no}.{' '}
                            {booking.status === 'DONE' ? (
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
                              : `Needed ${dayRange(booking.wanted_from, booking.wanted_to)}`}
                          </p>
                        </div>
                        <Tag tone={BOOKING_TONES[booking.status as BookingStatus]}>
                          {bookingStatus(booking.status as BookingStatus, booking.unit)}
                        </Tag>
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
          {editing && editing !== 'farmer' && (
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
