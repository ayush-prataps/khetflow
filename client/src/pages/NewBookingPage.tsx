import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { acres, day, phoneNumber, time, timeAgo, weekday } from '@shared/format.ts';
import { usualCrop } from '@shared/job.ts';
import { CROPS, SOURCES, type Source } from '@shared/labels.ts';
import { bookingInput } from '@shared/schemas.ts';
import { FieldForm } from '../components/FarmerForm.tsx';
import { FarmerPicker } from '../components/FarmerPicker.tsx';
import { Choices, Dialog } from '../components/form.tsx';
import { useShowBooked } from '../components/JustBooked.tsx';
import { TimePicker, useTimes } from '../components/TimePicker.tsx';
import { Button, ButtonLink, ErrorNote, Loaded, PageHeader } from '../components/ui.tsx';
import { isOverdue, useMachines } from '../components/Upkeep.tsx';
import {
  needsField,
  price,
  RentalPicker,
  ToolDays,
  useRental,
} from '../components/WhatAndWhen.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useLookups, useSave } from '../lib/hooks.ts';
import type { BookingSaved, FarmerDetail, FreeDay, RequestRow } from '../lib/types.ts';

const dayTime = (start: string) => `${weekday(start)} ${day(start)}, ${time(start)}`;

export function NewBookingPage() {
  const [address] = useSearchParams();
  const requestId = address.get('request');
  const request = useQuery({
    queryKey: ['requests', 'one', requestId],
    queryFn: () => api.get<RequestRow>(`/requests/${requestId}`),
    enabled: !!requestId,
  });

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="New booking"
        note="As soon as you book, the job is in the calendar with its machine and operator."
      >
        <ButtonLink to={`/book/group${requestId ? `?request=${requestId}` : ''}`} look="plain">
          Book for many families
        </ButtonLink>
      </PageHeader>
      {requestId ? (
        <Loaded query={request}>
          {(from) => (
            <BookingSteps
              key={from.id}
              request={from}
              startFarmer={from.farmers.length === 1 ? from.farmers[0]!.id : null}
            />
          )}
        </Loaded>
      ) : (
        <BookingSteps startFarmer={Number(address.get('farmer')) || null} />
      )}
    </div>
  );
}

function BookingSteps(props: { request?: RequestRow; startFarmer: number | null }) {
  const { request } = props;
  const [farmerId, setFarmerId] = useState(props.startFarmer);
  const farmer = useQuery({
    queryKey: ['farmers', String(farmerId)],
    queryFn: () => api.get<FarmerDetail>(`/farmers/${farmerId}`),
    enabled: !!farmerId,
  });
  return (
    <div className="space-y-6">
      {request && (
        <div className="bg-shade rounded-lg px-4 py-3">
          <p>
            {SOURCES[request.source as Source]} from {phoneNumber(request.phone)},{' '}
            {timeAgo(request.received_at)}
          </p>
          {request.note && <p className="mt-1 font-medium">{request.note}</p>}
          {request.audio_file_id && (
            <audio
              controls
              preload="none"
              src={`/api/files/${request.audio_file_id}`}
              className="mt-2 h-10 w-full max-w-xs"
            />
          )}
        </div>
      )}
      {farmerId ? (
        <Loaded query={farmer}>
          {(person) => (
            <BookingForm
              key={person.id}
              farmer={person}
              request={request}
              onChangeFarmer={() => setFarmerId(null)}
            />
          )}
        </Loaded>
      ) : (
        <FarmerPicker startWith={request?.phone} onPick={setFarmerId} />
      )}
    </div>
  );
}

function BookingForm(props: {
  farmer: FarmerDetail;
  request?: RequestRow;
  onChangeFarmer: () => void;
}) {
  const { farmer, request } = props;
  const [addingField, setAddingField] = useState(false);
  const { values, set, change, errors, setErrors, check } = useForm({
    rentalTypeId: null as number | null,
    fieldId: farmer.fields.length === 1 ? farmer.fields[0]!.id : null,
    crop: usualCrop(dayFromToday()),
    day: dayFromToday(),
    until: dayFromToday(1),
  });
  const rental = useRental(values.rentalTypeId);
  const agreed = useLookups().data?.groups.find((group) => group.id === farmer.group_id)?.rates;
  const onField = needsField(rental);
  const times = useTimes<FreeDay>('/times', {
    rentalTypeId: onField ? values.rentalTypeId : null,
    fieldId: values.fieldId,
  });
  const free = onField ? times.picked?.free : undefined;
  // Everything but the harvester is pulled or driven by a tractor.
  const engine = rental?.code === 'HARVESTER' ? 'HARVESTER' : 'TRACTOR';
  const overdue = useMachines().data?.filter((one) => one.type === engine && isOverdue(one)) ?? [];
  const showBooked = useShowBooked();
  const save = useSave(
    (input: object) => api.post<BookingSaved>('/bookings', input),
    (saved) => showBooked([saved]),
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (onField && !values.fieldId) return setErrors({ fieldId: 'Choose the field' });
    const input = check(bookingInput, {
      ...values,
      farmerId: farmer.id,
      requestId: request?.id,
      ...(onField
        ? { day: times.picked?.day, start: free?.start, until: null }
        : { fieldId: null, crop: null }),
    });
    if (input)
      save.mutate(input, {
        onError: (error) => {
          setErrors(error.fields);
          // Someone was faster. Show what is free now.
          void times.query.refetch();
        },
      });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-7">
      <div className="border-line flex items-center justify-between gap-4 rounded-lg border px-4 py-3">
        <div>
          <p className="font-medium">{farmer.name}</p>
          <p className="text-soft">
            {farmer.village}, {phoneNumber(farmer.phone)}
          </p>
        </div>
        <Button look="quiet" onClick={props.onChangeFarmer}>
          Change
        </Button>
      </div>
      <RentalPicker
        value={values.rentalTypeId}
        onChange={(id) => set('rentalTypeId', id)}
        agreed={agreed}
        error={errors.rentalTypeId}
      />
      {onField && (
        <fieldset>
          <legend className="mb-1 font-medium">Which field?</legend>
          <div className="space-y-2">
            {farmer.fields.map((field) => (
              <label
                key={field.id}
                className="border-line has-checked:border-leaf has-checked:bg-leaf-light has-focus-visible:outline-leaf flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-lg border px-4 py-2 has-focus-visible:outline-2"
              >
                <input
                  type="radio"
                  name="field"
                  className="sr-only"
                  checked={values.fieldId === field.id}
                  onChange={() => set('fieldId', field.id)}
                />
                <span>
                  <span className="font-medium">{field.name}</span>, {field.village}
                </span>
                <span className="tabular-nums">{acres(field.area_acres)}</span>
              </label>
            ))}
            <Button look="quiet" onClick={() => setAddingField(true)}>
              Add another field
            </Button>
          </div>
          {errors.fieldId && <p className="text-brick mt-1 text-sm">{errors.fieldId}</p>}
        </fieldset>
      )}
      {rental && onField && values.fieldId && (
        <>
          <Choices
            label="Which crop?"
            value={values.crop}
            options={CROPS}
            onChange={(crop) => set('crop', crop)}
          />
          <div>
            <TimePicker times={times} />
            {overdue.length > 0 && (
              <p className="bg-mustard-light mt-3 rounded-lg px-4 py-3">
                {overdue.map((one) => one.code).join(' and ')} cannot be booked until the mechanic
                has done the service.{' '}
                <Link to="/machines?show=service" className="text-leaf font-medium">
                  See the service
                </Link>
              </p>
            )}
          </div>
        </>
      )}
      {rental && !onField && (
        <ToolDays day={values.day} until={values.until} errors={errors} onChange={change} />
      )}
      {rental && (!onField || values.fieldId) && (
        <div className="space-y-3">
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="submit" busy={save.isPending} disabled={onField && !free}>
              {free ? `Book ${dayTime(free.start)}` : `Book ${rental.name}`}
            </Button>
            <p className="text-soft">
              {free && `${free.machines.join(' and ')} with ${free.operator}. `}
              {price(rental, agreed)}
              {!onField && ', and ₹1,000 deposit that comes back'}
            </p>
          </div>
        </div>
      )}
      {addingField && (
        <Dialog title="Add field" onClose={() => setAddingField(false)}>
          <FieldForm
            farmer={farmer}
            onSaved={(id) => {
              set('fieldId', id);
              setAddingField(false);
            }}
          />
        </Dialog>
      )}
    </form>
  );
}
