import { rupees } from '@shared/format.ts';
import { RENTAL_UNITS, type RentalUnit } from '@shared/labels.ts';
import { dayFromToday, useLookups } from '../lib/hooks.ts';
import type { AgreedRate, RentalType } from '../lib/types.ts';
import { TextBox } from './form.tsx';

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

/** A tool goes home for whole days, so it needs two days and no time. */
export function ToolDays(props: {
  day: string;
  until: string;
  errors: Record<string, string>;
  words?: { collect: string; back: string };
  onChange: (changes: { day?: string; until?: string }) => void;
}) {
  const { day, until, errors, onChange, words } = props;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextBox
        label={words?.collect ?? 'Collects it on'}
        type="date"
        min={dayFromToday()}
        value={day}
        onChange={(event) => onChange({ day: event.target.value })}
        error={errors.day}
      />
      <TextBox
        label={words?.back ?? 'Brings it back on'}
        type="date"
        min={day}
        value={until}
        onChange={(event) => onChange({ until: event.target.value })}
        error={errors.until}
      />
    </div>
  );
}
