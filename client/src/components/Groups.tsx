import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { UsersRound } from 'lucide-react';
import { count, phoneNumber } from '@shared/format.ts';
import { groupInput } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm, useLookups, useSave, useUser } from '../lib/hooks.ts';
import type { Family, Group } from '../lib/types.ts';
import { VillageSelect } from './FieldInputs.tsx';
import { Dialog, SelectBox, TextBox } from './form.tsx';
import { Button, ButtonLink, Empty, ErrorNote, Loaded } from './ui.tsx';
import { price, rateOf } from './WhatAndWhen.tsx';

const families = (n: number) => count(n, 'family', 'families');

/** Every farmer group with its head, its families and what it has agreed to pay. */
export function GroupList() {
  const lookups = useLookups();
  const isOwner = useUser().data?.role === 'OWNER';
  const [open, setOpen] = useState<{ group: Group; to: 'change' | 'delete' } | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Loaded query={lookups} rows={3}>
        {({ groups, rentalTypes }) =>
          groups.length ? (
            <ul className="border-line divide-line divide-y border-b">
              {groups.map((group) => {
                const agreed = rentalTypes.filter((rental) => rateOf(group, rental));
                return (
                  <li
                    key={group.id}
                    className="grid gap-x-4 gap-y-1 py-3 lg:grid-cols-[1.1fr_1fr_1.3fr_auto] lg:items-center"
                  >
                    <div>
                      <p className="font-medium">{group.name}</p>
                      <p className="text-soft">
                        {group.village}, {families(group.families)}
                      </p>
                    </div>
                    <div>
                      <p>{group.head ? `Head: ${group.head}` : 'No head chosen'}</p>
                      <p className="text-soft tabular-nums">
                        {group.head_phone && phoneNumber(group.head_phone)}
                      </p>
                    </div>
                    <div className="text-soft">
                      {agreed.map((rental) => (
                        <p key={rental.id}>
                          {rental.name} {price({ ...rental, rate_paise: rateOf(group, rental)! })}
                        </p>
                      ))}
                      {!agreed.length && <p>Pays the normal prices</p>}
                    </div>
                    <div className="-ml-4 flex flex-wrap lg:-mr-4 lg:ml-0">
                      <Button look="quiet" onClick={() => setOpen({ group, to: 'change' })}>
                        Change
                      </Button>
                      {isOwner && (
                        <>
                          <ButtonLink look="quiet" to="/machines#rates">
                            Rates
                          </ButtonLink>
                          <Button look="quiet" onClick={() => setOpen({ group, to: 'delete' })}>
                            Delete
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No farmer groups yet.">
              A group can agree its own rates, and its head can book for all its families.
            </Empty>
          )
        }
      </Loaded>
      {open?.to === 'change' && <GroupDialog group={open.group} onClose={close} />}
      {open?.to === 'delete' && <DeleteDialog group={open.group} onClose={close} />}
    </>
  );
}

export function NewGroupButton() {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Button onClick={() => setAdding(true)}>
        <UsersRound className="size-5" aria-hidden /> New group
      </Button>
      {adding && <GroupDialog onClose={() => setAdding(false)} />}
    </>
  );
}

const useFamilies = (from: string) =>
  useQuery({
    queryKey: ['families', from],
    queryFn: () => api.get<Family[]>(`/families?${from}`),
    enabled: !from.endsWith('='),
  });

function GroupDialog({ group, onClose }: { group?: Group; onClose: () => void }) {
  const members = useFamilies(`groupId=${group?.id ?? ''}`);
  return (
    <Dialog title={group ? `Change ${group.name}` : 'New group'} onClose={onClose}>
      {group ? (
        <Loaded query={members}>
          {(list) => <GroupForm group={group} members={list} onSaved={onClose} />}
        </Loaded>
      ) : (
        <GroupForm members={[]} onSaved={onClose} />
      )}
    </Dialog>
  );
}

function GroupForm(props: { group?: Group; members: Family[]; onSaved: () => void }) {
  const { group } = props;
  // As they were when the form opened, so a refresh behind it does not move the list.
  const [members] = useState(props.members);
  const [chosen, setChosen] = useState(members.map((family) => family.id));
  const { values, set, errors, setErrors, check } = useForm({
    name: group?.name ?? '',
    villageId: String(group?.village_id ?? ''),
    headFarmerId: String(group?.head_farmer_id ?? ''),
  });
  const village = useFamilies(`villageId=${values.villageId}`);
  const save = useSave(
    (input: object) => (group ? api.put(`/groups/${group.id}`, input) : api.post('/groups', input)),
    props.onSaved,
  );
  const isMember = (family: Family) => members.some((member) => member.id === family.id);
  const people = [...members, ...(village.data ?? []).filter((family) => !isMember(family))];
  const inOther = (family: Family) => !!family.group_id && family.group_id !== group?.id;

  const choose = (ids: number[]) => {
    setChosen(ids);
    if (!ids.includes(Number(values.headFarmerId))) set('headFarmerId', '');
    setErrors(({ memberIds: _fixed, ...rest }) => rest);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(groupInput, { ...values, memberIds: chosen });
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextBox
        label="Name of the group"
        value={values.name}
        onChange={(event) => set('name', event.target.value)}
        error={errors.name}
      />
      <VillageSelect
        value={values.villageId}
        onChange={(value) => {
          set('villageId', value);
          choose(chosen.filter((id) => members.some((member) => member.id === id)));
        }}
        error={errors.villageId}
      />
      <fieldset>
        <div className="mb-1 flex min-h-11 items-center justify-between">
          <legend className="float-left font-medium">
            Families{chosen.length > 0 && `, ${chosen.length} chosen`}
          </legend>
          {people.length > 0 && (
            <Button
              look="quiet"
              className="-mr-4"
              onClick={() =>
                choose(
                  chosen.length
                    ? []
                    : people.filter((family) => !inOther(family)).map((family) => family.id),
                )
              }
            >
              {chosen.length ? 'Clear all' : 'Choose all'}
            </Button>
          )}
        </div>
        {people.length ? (
          <ul className="border-line divide-line max-h-64 divide-y overflow-y-auto rounded-lg border">
            {people.map((family) => (
              <li key={family.id}>
                <label className="hover:bg-shade flex min-h-11 cursor-pointer items-center gap-3 px-3">
                  <input
                    type="checkbox"
                    className="accent-leaf size-5 shrink-0"
                    checked={chosen.includes(family.id)}
                    onChange={(event) =>
                      choose(
                        event.target.checked
                          ? [...chosen, family.id]
                          : chosen.filter((id) => id !== family.id),
                      )
                    }
                  />
                  <span className="flex-1">{family.name}</span>
                  <span className="text-soft text-right text-sm tabular-nums">
                    {inOther(family) ? `Now in ${family.group}` : phoneNumber(family.phone)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : values.villageId ? (
          <Loaded query={village} rows={2}>
            {() => <p className="text-soft">No farmers saved in this village yet.</p>}
          </Loaded>
        ) : (
          <p className="text-soft">Choose the village to see its families.</p>
        )}
        {errors.memberIds && <p className="text-brick mt-1 text-sm">{errors.memberIds}</p>}
      </fieldset>
      <SelectBox
        label="Head of the group"
        value={values.headFarmerId}
        onChange={(event) => set('headFarmerId', event.target.value)}
        error={errors.headFarmerId}
        hint="Their number is filled in when booking for many families."
      >
        <option value="">Choose from the families above</option>
        {people
          .filter((family) => chosen.includes(family.id))
          .map((family) => (
            <option key={family.id} value={family.id}>
              {family.name}, {phoneNumber(family.phone)}
            </option>
          ))}
      </SelectBox>
      <ErrorNote error={save.error} />
      <Button type="submit" busy={save.isPending}>
        Save group
      </Button>
    </form>
  );
}

function DeleteDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const remove = useSave(() => api.delete(`/groups/${group.id}`), onClose);
  return (
    <Dialog title={`Delete ${group.name}?`} onClose={onClose}>
      <div className="space-y-4">
        <p>
          The group and its agreed rates are deleted. Its families stay saved and pay the normal
          rates from now on. Bookings already made keep their rate.
        </p>
        <ErrorNote error={remove.error} />
        <div className="flex flex-wrap gap-2">
          <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate(undefined)}>
            Delete group
          </Button>
          <Button look="plain" onClick={onClose}>
            Keep it
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
