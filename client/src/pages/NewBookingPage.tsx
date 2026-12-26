import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { acres, phoneNumber, timeAgo } from '@shared/format.ts';
import { SOURCES, type Source } from '@shared/labels.ts';
import { bookingInput } from '@shared/schemas.ts';
import { AfterBooking } from '../components/AfterBooking.tsx';
import { FieldForm } from '../components/FarmerForm.tsx';
import { FarmerPicker } from '../components/FarmerPicker.tsx';
import { Dialog } from '../components/form.tsx';
import {
  Button,
  ButtonLink,
  ErrorNote,
  Loaded,
  PageHeader,
  PhoneMessage,
} from '../components/ui.tsx';
import {
  CropAndDates,
  needsField,
  price,
  RentalPicker,
  startingValues,
  useRental,
} from '../components/WhatAndWhen.tsx';
import { api } from '../lib/api.ts';
import { useForm, useLookups, useSave } from '../lib/hooks.ts';
import type { BookingSaved, FarmerDetail, RequestRow } from '../lib/types.ts';

export function NewBookingPage() {
  const [address, setAddress] = useSearchParams();
  const requestId = address.get('request');
  const [saved, setSaved] = useState<BookingSaved | null>(null);
  const request = useQuery({
    queryKey: ['requests', 'one', requestId],
    queryFn: () => api.get<RequestRow>(`/requests/${requestId}`),
    enabled: !!requestId,
  });

  if (saved) {
    return (
      <SavedPanel
        saved={saved}
        onAnother={() => {
          setSaved(null);
          setAddress({});
        }}
      />
    );
  }
  return (
    <div className="max-w-2xl">
      <PageHeader title="New booking">
        <ButtonLink to={`/bookings/group${requestId ? `?request=${requestId}` : ''}`} look="plain">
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
              onSaved={setSaved}
            />
          )}
        </Loaded>
      ) : (
        <BookingSteps startFarmer={Number(address.get('farmer')) || null} onSaved={setSaved} />
      )}
    </div>
  );
}

function BookingSteps(props: {
  request?: RequestRow;
  startFarmer: number | null;
  onSaved: (saved: BookingSaved) => void;
}) {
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
            {timeAgo(request.received_at)}. Their turn counts from then.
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
              onSaved={props.onSaved}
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
  onSaved: (saved: BookingSaved) => void;
}) {
  const { farmer, request } = props;
  const [addingField, setAddingField] = useState(false);
  const { values, set, change, errors, setErrors, check } = useForm({
    ...startingValues(),
    fieldId: farmer.fields.length === 1 ? farmer.fields[0]!.id : (null as number | null),
  });
  const rental = useRental(values.rentalTypeId);
  const agreed = useLookups().data?.groups.find((group) => group.id === farmer.group_id)?.rates;
  const onField = needsField(rental);
  const save = useSave(
    (input: object) => api.post<BookingSaved>('/bookings', input),
    props.onSaved,
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(bookingInput, {
      ...values,
      farmerId: farmer.id,
      requestId: request?.id,
      fieldId: onField ? values.fieldId : null,
      crop: onField ? values.crop : null,
    });
    if (!input) return;
    if (onField && !input.fieldId) return setErrors({ fieldId: 'Choose the field' });
    if (onField && !input.crop) return setErrors({ crop: 'Choose the crop' });
    save.mutate(input, { onError: (error) => setErrors(error.fields) });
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
      {rental && (
        <>
          <CropAndDates values={values} showCrop={onField} errors={errors} onChange={change} />
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="submit" busy={save.isPending}>
              Book {rental.name}
            </Button>
            <p className="text-soft">
              {price(rental, agreed)}.{' '}
              {onField
                ? 'The bill follows what is measured on the day.'
                : 'A deposit of ₹1,000 is taken when they collect it.'}
            </p>
          </div>
        </>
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

function SavedPanel({ saved, onAnother }: { saved: BookingSaved; onAnother: () => void }) {
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={`Booked for ${saved.farmer}`}
        note={`Booking ${saved.token}, turn ${saved.turn} for ${saved.rental}.`}
      />
      <h2 className="mb-2">Message sent to {phoneNumber(saved.phone)}</h2>
      <PhoneMessage body={saved.message} />
      <p className="text-soft mt-1 text-sm">
        Simulated: the message is kept in Messages and does not reach a real phone.
      </p>
      <AfterBooking who={saved.farmer} timeGivenFrom={saved.timeGivenFrom}>
        <Button look="plain" onClick={onAnother}>
          New booking
        </Button>
        <ButtonLink to={`/farmers/${saved.farmerId}`} look="quiet">
          Open {saved.farmer}
        </ButtonLink>
      </AfterBooking>
    </div>
  );
}
