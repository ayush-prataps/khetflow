import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { acres, count } from '@shared/format.ts';
import { usualCrop } from '@shared/job.ts';
import { CROPS } from '@shared/labels.ts';
import { groupBookingInput } from '@shared/schemas.ts';
import { VillageSelect } from '../components/FieldInputs.tsx';
import { Choices, PhoneBox, SelectBox, TextBox } from '../components/form.tsx';
import { useShowBooked } from '../components/JustBooked.tsx';
import { Button, Empty, ErrorNote, Loaded, PageHeader } from '../components/ui.tsx';
import { price, RentalPicker, useRental } from '../components/WhatAndWhen.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useLookups, useSave } from '../lib/hooks.ts';
import type { BookingSaved, Family, RequestRow } from '../lib/types.ts';

/** One caller, such as a sarpanch, books for many families. Each family gets its own booking. */
export function GroupBookingPage() {
  const [address] = useSearchParams();
  const requestId = address.get('request');
  const request = useQuery({
    queryKey: ['requests', 'one', requestId],
    queryFn: () => api.get<RequestRow>(`/requests/${requestId}`),
    enabled: !!requestId,
  });
  return (
    <>
      <PageHeader
        title="Book for many families"
        note="Each family gets its own time, machine, operator and message. All of it is in the calendar at once."
      />
      {requestId ? (
        <Loaded query={request}>{(from) => <GroupForm request={from} />}</Loaded>
      ) : (
        <GroupForm />
      )}
    </>
  );
}

function GroupForm({ request }: { request?: RequestRow }) {
  const groups = useLookups().data?.groups ?? [];
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const { values, set, errors, setErrors, check } = useForm({
    rentalTypeId: null as number | null,
    crop: usualCrop(dayFromToday()),
    day: dayFromToday(1),
    callerPhone: request?.phone ?? '',
    groupId: '',
    villageId: '',
  });
  const rental = useRental(values.rentalTypeId);
  const agreed = groups.find((group) => group.id === Number(values.groupId))?.rates;
  const from = values.groupId
    ? `groupId=${values.groupId}`
    : values.villageId
      ? `villageId=${values.villageId}`
      : '';
  const families = useQuery({
    queryKey: ['families', from],
    queryFn: () => api.get<Family[]>(`/families?${from}`),
    enabled: !!from,
  });
  const save = useSave(
    (input: object) => api.post<BookingSaved[]>('/bookings/group', input),
    useShowBooked(),
  );

  const alreadyBooked = (family: Family, fieldId: number) =>
    family.booked.find(
      (booking) => booking.field_id === fieldId && booking.rental_type_id === values.rentalTypeId,
    );
  const canBook = (family: Family) =>
    family.fields.filter((field) => !alreadyBooked(family, field.id));
  const picked = (families.data ?? []).flatMap((family) =>
    canBook(family)
      .filter((field) => chosen[family.id] === field.id)
      .map((field) => ({ family, field })),
  );
  const total =
    picked.reduce((sum, { field }) => sum + Math.round(field.area_acres * 100), 0) / 100;

  const chooseWhere = (key: 'groupId' | 'villageId', value: string) => {
    set('groupId', '');
    set('villageId', '');
    set(key, value);
    setChosen({});
    const head = key === 'groupId' && groups.find((group) => group.id === Number(value));
    if (head && head.head_phone && !request) set('callerPhone', head.head_phone);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(groupBookingInput, {
      ...values,
      requestId: request?.id,
      families: picked.map(({ family, field }) => ({ farmerId: family.id, fieldId: field.id })),
    });
    if (!input) return;
    save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-10 xl:grid-cols-2">
      <div className="space-y-7">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectBox
            label="Farmer group"
            value={values.groupId}
            onChange={(event) => chooseWhere('groupId', event.target.value)}
          >
            <option value="">Choose</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </SelectBox>
          <VillageSelect
            label="or a whole village"
            value={values.villageId}
            onChange={(value) => chooseWhere('villageId', value)}
          />
        </div>
        <PhoneBox
          label="Who is asking for them?"
          value={values.callerPhone}
          onChange={(event) => set('callerPhone', event.target.value)}
          error={errors.callerPhone}
          hint="Every family keeps the time of this call"
        />
        <RentalPicker
          value={values.rentalTypeId}
          onChange={(id) => set('rentalTypeId', id)}
          error={errors.rentalTypeId}
          machinesOnly
          agreed={agreed}
        />
        <Choices
          label="Which crop?"
          value={values.crop}
          options={CROPS}
          onChange={(crop) => set('crop', crop)}
        />
        <div className="max-w-72">
          <TextBox
            label="Work can start on"
            type="date"
            min={dayFromToday()}
            value={values.day}
            onChange={(event) => set('day', event.target.value)}
            error={errors.day}
            hint="One family after the other, each at the first free time in the 7 days from here"
          />
        </div>
      </div>
      <section>
        <div className="mb-2 flex items-center justify-between gap-4">
          <h2>Families</h2>
          {!!families.data?.length && (
            <Button
              look="quiet"
              onClick={() =>
                setChosen(
                  picked.length
                    ? {}
                    : Object.fromEntries(
                        families.data.flatMap((family) =>
                          canBook(family)
                            .slice(0, 1)
                            .map((field) => [family.id, field.id]),
                        ),
                      ),
                )
              }
            >
              {picked.length ? 'Clear all' : 'Choose all'}
            </Button>
          )}
        </div>
        {from ? (
          <Loaded query={families}>
            {(list) =>
              list.length ? (
                <ul className="border-line divide-line divide-y border-y xl:max-h-[32rem] xl:overflow-y-auto">
                  {list.map((family) => (
                    <FamilyRow
                      key={family.id}
                      family={family}
                      free={canBook(family)}
                      fieldId={chosen[family.id]}
                      onChange={(fieldId) =>
                        setChosen(({ [family.id]: _old, ...rest }) =>
                          fieldId ? { ...rest, [family.id]: fieldId } : rest,
                        )
                      }
                    />
                  ))}
                </ul>
              ) : (
                <Empty title="No farmers saved here yet." />
              )
            }
          </Loaded>
        ) : (
          <Empty title="Choose a group or a village.">
            Its families appear here with their fields.
          </Empty>
        )}
        {errors.families && <p className="text-brick mt-2 text-sm">{errors.families}</p>}
        <div className="mt-5 space-y-3">
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="submit" busy={save.isPending}>
              Book for {count(picked.length, 'family', 'families')}
            </Button>
            <p className="text-soft">
              {acres(total)}
              {rental && `, ${price(rental, agreed)}`}
              {values.villageId && '. Group members get their agreed rate.'}
            </p>
          </div>
        </div>
      </section>
    </form>
  );
}

function FamilyRow(props: {
  family: Family;
  free: Family['fields'];
  fieldId?: number;
  onChange: (fieldId: number | null) => void;
}) {
  const { family, free, fieldId, onChange } = props;
  return (
    <li className="flex items-center gap-3 px-1 py-2">
      <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="accent-leaf size-5 shrink-0"
          checked={!!fieldId}
          disabled={!free.length}
          onChange={(event) => onChange(event.target.checked ? free[0]!.id : null)}
        />
        <span className={free.length ? 'font-medium' : 'text-soft'}>{family.name}</span>
      </label>
      {!family.fields.length ? (
        <span className="text-soft">No field saved</span>
      ) : !free.length ? (
        <span className="text-soft">Already booked</span>
      ) : free.length === 1 ? (
        <span className="tabular-nums">{acres(free[0]!.area_acres)}</span>
      ) : (
        <select
          aria-label={`Field of ${family.name}`}
          className="border-line min-h-11 max-w-48 rounded-lg border bg-white px-2"
          value={fieldId ?? free[0]!.id}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {free.map((field) => (
            <option key={field.id} value={field.id}>
              {acres(field.area_acres)}, {field.name}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}
