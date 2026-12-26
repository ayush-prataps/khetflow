import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { count, phoneNumber, rupees } from '@shared/format.ts';
import { MACHINE_TYPES, RENTAL_UNITS, type MachineType, type RentalUnit } from '@shared/labels.ts';
import { groupRateInput } from '@shared/schemas.ts';
import { Dialog, TextBox } from '../components/form.tsx';
import { Button, ErrorNote, Loaded, PageHeader } from '../components/ui.tsx';
import { needsField, price, rateOf } from '../components/WhatAndWhen.tsx';
import { api } from '../lib/api.ts';
import { useForm, useLookups, useSave, useUser } from '../lib/hooks.ts';
import type { Fleet, Group, RentalType } from '../lib/types.ts';

export function MachinesPage() {
  const fleet = useQuery({ queryKey: ['fleet'], queryFn: () => api.get<Fleet>('/fleet') });
  return (
    <Loaded query={fleet}>
      {({ machines, operators }) => (
        <>
          <PageHeader
            title="Machines"
            note={`${count(machines.length, 'machine')} and ${count(operators.length, 'operator')}`}
          />
          <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
            {(Object.entries(MACHINE_TYPES) as [MachineType, string][]).map(([type, label]) => (
              <Section
                key={type}
                title={label}
                rows={machines.filter((m) => m.type === type).map((m) => [m.id, m.code, m.name])}
              />
            ))}
            <Section
              title="Operators"
              rows={operators.map((person) => [person.id, person.name, phoneNumber(person.phone)])}
            />
          </div>
          <Rates />
        </>
      )}
    </Loaded>
  );
}

/** What each farmer group has agreed to pay. Only the owner can change it. */
function Rates() {
  const lookups = useLookups();
  const isOwner = useUser().data?.role === 'OWNER';
  const [changing, setChanging] = useState<{ group: Group; rental: RentalType } | null>(null);
  // The Farmers page links straight to this part.
  const section = useRef<HTMLElement>(null);
  const wanted = useLocation().hash === '#rates';
  useEffect(() => {
    if (wanted) section.current?.scrollIntoView();
  }, [wanted]);
  return (
    <section ref={section} className="mt-10">
      <h2>Rates agreed with farmer groups</h2>
      <p className="text-soft">
        New bookings for a group member use the agreed rate by themselves. Bookings already made
        keep their rate. Groups are added and changed under{' '}
        <Link to="/farmers?show=groups" className="text-leaf font-medium hover:underline">
          Farmers
        </Link>
        .
      </p>
      <Loaded query={lookups}>
        {({ groups, rentalTypes }) => {
          const machines = rentalTypes.filter(needsField);
          return (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full">
                <thead className="text-soft text-left text-sm">
                  <tr>
                    <th className="py-2 pr-4 font-normal">Group</th>
                    {machines.map((rental) => (
                      <th key={rental.id} className="px-2 py-2 text-right font-normal">
                        <span className="text-ink block font-medium">{rental.name}</span>
                        <span className="whitespace-nowrap">{price(rental)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((group) => (
                    <tr key={group.id} className="border-line border-t">
                      <td className="py-2 pr-4 font-medium whitespace-nowrap">{group.name}</td>
                      {machines.map((rental) => {
                        const rate = rateOf(group, rental);
                        const text = rate ? rupees(rate) : 'Normal rate';
                        return (
                          <td key={rental.id} className="px-2 py-2 text-right whitespace-nowrap">
                            {isOwner ? (
                              <Button
                                look="quiet"
                                className="-mr-4"
                                aria-label={`${group.name}, ${rental.name}: ${text}. Change`}
                                onClick={() => setChanging({ group, rental })}
                              >
                                {text}
                              </Button>
                            ) : (
                              <span className={rate ? 'font-medium' : 'text-soft'}>{text}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loaded>
      {changing && <RateDialog {...changing} onClose={() => setChanging(null)} />}
    </section>
  );
}

function RateDialog(props: { group: Group; rental: RentalType; onClose: () => void }) {
  const { group, rental, onClose } = props;
  const rate = rateOf(group, rental);
  const { values, set, errors, check } = useForm({ rupees: rate ? String(rate / 100) : '' });
  const save = useSave((input: object) => api.put('/group-rates', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(groupRateInput, {
      groupId: group.id,
      rentalTypeId: rental.id,
      rupees: values.rupees.trim(),
    });
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={`${rental.name} for ${group.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label={`Agreed rate in rupees per ${RENTAL_UNITS[rental.unit as RentalUnit]}`}
          inputMode="decimal"
          value={values.rupees}
          onChange={(event) => set('rupees', event.target.value)}
          error={errors.rupees}
          hint={`Leave empty for the normal rate, ${price(rental)}.`}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save rate
        </Button>
      </form>
    </Dialog>
  );
}

const Section = ({
  title,
  rows,
}: {
  title: string;
  rows: [id: number, name: string, detail: string][];
}) => (
  <section>
    <h2 className="flex justify-between">
      {title} <span className="text-soft tabular-nums">{rows.length}</span>
    </h2>
    <ul className="border-line divide-line mt-2 divide-y border-t">
      {rows.map(([id, name, detail]) => (
        <li key={id} className="flex justify-between gap-4 py-2">
          <span className="font-medium">{name}</span>
          <span className="text-soft tabular-nums">{detail}</span>
        </li>
      ))}
    </ul>
  </section>
);
