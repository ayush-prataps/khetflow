import { useState, type FormEvent } from 'react';
import { farmerInput, fieldInput, newFarmerInput } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm, useLookups, useSave } from '../lib/hooks.ts';
import type { Farmer, FarmerField } from '../lib/types.ts';
import { EMPTY_FIELD, FieldInputs, VillageSelect, type FieldValues } from './FieldInputs.tsx';
import { PhoneBox, SelectBox, TextBox } from './form.tsx';
import { Button, ErrorNote } from './ui.tsx';

/** Adds a farmer with the first field, or changes a saved farmer. */
export function FarmerForm(props: {
  farmer?: Farmer;
  phone?: string;
  onSaved: (farmerId: number) => void;
}) {
  const { farmer, onSaved } = props;
  const groups = useLookups().data?.groups;
  const [field, setField] = useState<FieldValues>(EMPTY_FIELD);
  const { values, set, errors, setErrors, check } = useForm({
    name: farmer?.name ?? '',
    nameHi: farmer?.name_hi ?? '',
    phone: farmer?.phone ?? props.phone ?? '',
    villageId: String(farmer?.village_id ?? ''),
    groupId: farmer?.group_id ? String(farmer.group_id) : null,
  });
  const save = useSave(async (input: object) => {
    if (!farmer) return (await api.post<{ id: number }>('/farmers', input)).id;
    await api.put(`/farmers/${farmer.id}`, input);
    return farmer.id;
  }, onSaved);
  const phoneInUse = save.error?.code === 'PHONE_IN_USE';

  const submit = (sharedPhone: boolean) => (event: FormEvent) => {
    event.preventDefault();
    const input = farmer
      ? check(farmerInput)
      : check(newFarmerInput, { ...values, field, sharedPhone });
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };

  return (
    <form onSubmit={submit(false)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextBox
          label="Name"
          value={values.name}
          onChange={(event) => set('name', event.target.value)}
          error={errors.name}
        />
        <TextBox
          label="Name in Hindi"
          lang="hi"
          value={values.nameHi}
          onChange={(event) => set('nameHi', event.target.value)}
          error={errors.nameHi}
          hint="Used in messages. Can be left empty"
        />
        <PhoneBox
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={errors.phone}
        />
        <VillageSelect
          value={values.villageId}
          onChange={(value) => set('villageId', value)}
          error={errors.villageId}
        />
        {!!groups?.length && (
          <SelectBox
            label="Farmer group"
            value={values.groupId ?? ''}
            onChange={(event) => set('groupId', event.target.value || null)}
          >
            <option value="">None</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </SelectBox>
        )}
      </div>
      {!farmer && (
        <div className="border-line space-y-3 border-t pt-4">
          <p className="text-soft">
            Their field. You enter it once, and it is filled in every time after.
          </p>
          <FieldInputs
            values={field}
            villageId={values.villageId}
            errors={{ name: errors['field.name'], size: errors['field.size'] }}
            onChange={(key, value) => {
              setField((current) => ({ ...current, [key]: value }));
              setErrors(({ [`field.${key}`]: _fixed, ...rest }) => rest);
            }}
          />
        </div>
      )}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        {phoneInUse ? (
          <Button onClick={submit(true)} busy={save.isPending}>
            Yes, a different person
          </Button>
        ) : (
          <Button type="submit" busy={save.isPending}>
            {farmer ? 'Save changes' : 'Save farmer'}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Adds a field to a farmer, or corrects a saved one. */
export function FieldForm(props: {
  farmer: Farmer;
  field?: FarmerField;
  onSaved: (fieldId: number) => void;
}) {
  const { farmer, field, onSaved } = props;
  const { values, set, errors, setErrors, check } = useForm({
    name: field?.name ?? '',
    size: field ? String(field.said_value) : '',
    unit: (field?.said_unit ?? 'BIGHA') as FieldValues['unit'],
    villageId: String(field?.village_id ?? farmer.village_id),
  });
  const save = useSave(async (input: object) => {
    if (!field) return (await api.post<{ id: number }>(`/farmers/${farmer.id}/fields`, input)).id;
    await api.put(`/fields/${field.id}`, input);
    return field.id;
  }, onSaved);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(fieldInput);
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FieldInputs
        values={values}
        villageId={values.villageId}
        errors={errors}
        onChange={(key, value) => set(key, value as never)}
      />
      <VillageSelect
        label="Village the field is in"
        value={values.villageId}
        onChange={(value) => set('villageId', value)}
        error={errors.villageId}
      />
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending}>
        Save field
      </Button>
    </form>
  );
}
