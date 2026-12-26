import { rupees } from '@shared/format.ts';
import { CROPS, RENTAL_UNITS, type Crop, type RentalUnit } from '@shared/labels.ts';
import { dayFromToday, useLookups } from '../lib/hooks.ts';
import type { AgreedRate, RentalType } from '../lib/types.ts';
import { Choices, TextBox } from './form.tsx';

export interface WhatAndWhenValues {
  rentalTypeId: number | null;
  crop: Crop | null;
  wantedFrom: string;
  wantedTo: string;
}
export const startingValues = (): WhatAndWhenValues => ({
  rentalTypeId: null,
  crop: null,
  wantedFrom: dayFromToday(1),
  wantedTo: dayFromToday(3),
});

export const useRental = (id: number | null) =>
  useLookups().data?.rentalTypes.find((type) => type.id === id);
export const needsField = (rental?: RentalType) => !!rental && rental.unit !== 'DAY';
/** What a farmer group has agreed to pay for this, if anything. */
export const rateOf = (group: { rates: AgreedRate[] }, rental: RentalType) =>
  group.rates.find((rate) => rate.rental_type_id === rental.id)?.rate_paise;
/** A farmer group's agreed rate if there is one, or else the normal price. */
export function price(rental: RentalType, agreed: AgreedRate[] = []) {
  const own = rateOf({ rates: agreed }, rental);
  const text = `${rupees(own ?? rental.rate_paise)} per ${RENTAL_UNITS[rental.unit as RentalUnit]}`;
  return own ? `${text}, agreed rate` : text;
}

/** Which machine or tool. Tools can be left out, since a group books machines for its fields. */
export function RentalPicker(props: {
  value: number | null;
  onChange: (id: number) => void;
  error?: string;
  machinesOnly?: boolean;
  agreed?: AgreedRate[];
}) {
  const types =
    useLookups().data?.rentalTypes.filter((type) => !props.machinesOnly || needsField(type)) ?? [];
  return (
    <fieldset>
      <legend className="mb-1 font-medium">What do they need?</legend>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {types.map((type) => (
          <label
            key={type.id}
            className="border-line has-checked:border-leaf has-checked:bg-leaf-light has-focus-visible:outline-leaf cursor-pointer rounded-lg border bg-white px-4 py-3 has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name="rental"
              className="sr-only"
              checked={props.value === type.id}
              onChange={() => props.onChange(type.id)}
            />
            <span className="block leading-snug font-medium">{type.name}</span>
            <span className="text-soft text-sm">{price(type, props.agreed)}</span>
          </label>
        ))}
      </div>
      {props.error && <p className="text-brick mt-1 text-sm">{props.error}</p>}
    </fieldset>
  );
}

export function CropAndDates(props: {
  values: WhatAndWhenValues;
  showCrop: boolean;
  errors: Record<string, string>;
  onChange: (changes: Partial<WhatAndWhenValues>) => void;
}) {
  const { values, errors, onChange } = props;
  return (
    <div className="space-y-5">
      {props.showCrop && (
        <Choices
          label="Which crop?"
          value={values.crop}
          options={CROPS}
          onChange={(crop) => onChange({ crop })}
          error={errors.crop}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextBox
          label="Needed from"
          type="date"
          min={dayFromToday()}
          value={values.wantedFrom}
          onChange={(event) => {
            const wantedFrom = event.target.value;
            onChange({
              wantedFrom,
              wantedTo: values.wantedTo < wantedFrom ? wantedFrom : values.wantedTo,
            });
          }}
          error={errors.wantedFrom}
        />
        <TextBox
          label={props.showCrop ? 'Latest day that works' : 'Will bring it back on'}
          type="date"
          min={values.wantedFrom}
          value={values.wantedTo}
          onChange={(event) => onChange({ wantedTo: event.target.value })}
          error={errors.wantedTo}
        />
      </div>
    </div>
  );
}
