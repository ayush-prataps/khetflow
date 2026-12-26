import { useId } from 'react';
import { toAcres, type AreaUnit } from '@shared/area.ts';
import { FIELD_NAMES } from '@shared/field-names.ts';
import { acres } from '@shared/format.ts';
import { AREA_UNITS } from '@shared/labels.ts';
import { useLookups } from '../lib/hooks.ts';
import { Choices, SelectBox, TextBox } from './form.tsx';

export interface FieldValues {
  name: string;
  size: string;
  unit: AreaUnit;
}
export const EMPTY_FIELD: FieldValues = { name: '', size: '', unit: 'BIGHA' };

export function VillageSelect(props: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  label?: string;
  empty?: string;
}) {
  const { data } = useLookups();
  return (
    <SelectBox
      label={props.label ?? 'Village'}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
      error={props.error}
    >
      <option value="">{props.empty ?? 'Choose'}</option>
      {data?.villages.map((village) => (
        <option key={village.id} value={village.id}>
          {village.name} ({village.district})
        </option>
      ))}
    </SelectBox>
  );
}

/** Name and size of a field. Shows the acres at once, using the bigha of that village's district. */
export function FieldInputs(props: {
  values: FieldValues;
  villageId: string;
  errors: Partial<Record<keyof FieldValues, string>>;
  onChange: (key: keyof FieldValues, value: string) => void;
}) {
  const { values, errors, onChange } = props;
  const names = useId();
  const village = useLookups().data?.villages.find((one) => one.id === Number(props.villageId));
  const size = Number(values.size);
  const hint =
    values.unit === 'BIGHA' && village
      ? size > 0
        ? `${acres(toAcres(size, 'BIGHA', village.acres_per_bigha))}. In ${village.district}, 1 bigha is ${village.acres_per_bigha} acre`
        : `In ${village.district}, 1 bigha is ${village.acres_per_bigha} acre`
      : values.unit === 'BIGHA'
        ? 'Choose the village to see it in acres'
        : undefined;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <TextBox
          label="Field name"
          list={names}
          value={values.name}
          onChange={(event) => onChange('name', event.target.value)}
          error={errors.name}
          placeholder="For example, Roadside field"
        />
        <datalist id={names}>
          {Object.keys(FIELD_NAMES).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>
      <TextBox
        label="Size"
        inputMode="decimal"
        value={values.size}
        onChange={(event) => onChange('size', event.target.value)}
        error={errors.size}
        hint={hint}
      />
      <Choices
        label="Measured in"
        value={values.unit}
        options={AREA_UNITS}
        onChange={(unit) => onChange('unit', unit)}
      />
    </div>
  );
}
