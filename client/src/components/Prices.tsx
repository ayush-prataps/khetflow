import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import type { z } from 'zod';
import { rupees } from '@shared/format.ts';
import { RENTAL_UNITS, type RentalUnit } from '@shared/labels.ts';
import { bighaInput, groupRateInput, priceInput } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm, useLookups, useSave, useUser } from '../lib/hooks.ts';
import type { District, Group, RentalType } from '../lib/types.ts';
import { Dialog, TextBox } from './form.tsx';
import { Button, ErrorNote, Loaded } from './ui.tsx';
import { needsField, price, rateOf } from './WhatAndWhen.tsx';

// Everyone in the office sees these numbers. Only the owner changes them.
const useIsOwner = () => useUser().data?.role === 'OWNER';
const rupeesPer = (rental: RentalType) => `rupees per ${RENTAL_UNITS[rental.unit as RentalUnit]}`;
const asRupees = (paise?: number) => (paise ? String(paise / 100) : '');

/** What everyone pays unless their group has agreed something else. */
export function NormalPrices() {
  const lookups = useLookups();
  const [changing, setChanging] = useState<RentalType | 'diesel' | null>(null);
  return (
    <section>
      <h2>Normal prices</h2>
      <p className="text-soft">
        A new price is for new bookings. Bookings already made keep theirs.
      </p>
      <Loaded query={lookups}>
        {({ rentalTypes, dieselPaise }) => (
          <NumberList
            rows={[
              ...rentalTypes.map((rental) => ({
                id: rental.id,
                name: rental.name,
                text: price(rental),
                change: () => setChanging(rental),
              })),
              {
                id: 0,
                name: 'Diesel we buy',
                text: `${rupees(dieselPaise)} per litre`,
                change: () => setChanging('diesel'),
              },
            ]}
          />
        )}
      </Loaded>
      {changing === 'diesel' && (
        <ChangeNumber
          title="Price of diesel"
          label="Price in rupees per litre"
          hint="Used for the running cost of each machine. Diesel already filled keeps its price."
          name="rupees"
          start={asRupees(lookups.data?.dieselPaise)}
          schema={priceInput}
          path="/business/diesel-price"
          onClose={() => setChanging(null)}
        />
      )}
      {changing && changing !== 'diesel' && (
        <ChangeNumber
          title={`Price of ${changing.name}`}
          label={`Normal price in ${rupeesPer(changing)}`}
          hint="Bookings already made keep their price."
          name="rupees"
          start={asRupees(changing.rate_paise)}
          schema={priceInput}
          path={`/rentals/${changing.id}/price`}
          onClose={() => setChanging(null)}
        />
      )}
    </section>
  );
}

/** A bigha differs by district, so the owner sets it for each one. */
export function BighaSizes() {
  const lookups = useLookups();
  const [changing, setChanging] = useState<District | null>(null);
  return (
    <section>
      <h2>Size of 1 bigha</h2>
      <p className="text-soft">
        Turns a farmer&apos;s bigha into acres. Saved fields keep their acres.
      </p>
      <Loaded query={lookups}>
        {({ districts }) => (
          <NumberList
            rows={districts.map((district) => ({
              id: district.id,
              name: district.name,
              text: `${district.acres_per_bigha} acre`,
              change: () => setChanging(district),
            }))}
          />
        )}
      </Loaded>
      {changing && (
        <ChangeNumber
          title={`Bigha in ${changing.name}`}
          label="1 bigha in acres"
          hint="Used for sizes entered from now on. Saved fields keep their acres."
          name="acresPerBigha"
          start={String(changing.acres_per_bigha)}
          schema={bighaInput}
          path={`/districts/${changing.id}/bigha`}
          onClose={() => setChanging(null)}
        />
      )}
    </section>
  );
}

function NumberList(props: {
  rows: { id: number; name: string; text: string; change: () => void }[];
}) {
  const isOwner = useIsOwner();
  return (
    <ul className="border-line divide-line mt-2 divide-y border-t">
      {props.rows.map((row) => (
        <li key={row.id} className="flex min-h-11 items-center justify-between gap-4">
          <span className="font-medium">{row.name}</span>
          <span className="flex items-center">
            <span className="text-soft tabular-nums">{row.text}</span>
            {isOwner && (
              <Button
                look="quiet"
                className="-mr-4 ml-1"
                aria-label={`Change ${row.name}`}
                onClick={row.change}
              >
                Change
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What each farmer group has agreed to pay. Only the owner can change it. */
export function GroupRates() {
  const lookups = useLookups();
  const isOwner = useIsOwner();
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
                      <th key={rental.id} className="py-2 pr-4 pl-2 text-right font-normal">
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
                        const text = rate ? rupees(rate) : 'Normal price';
                        return (
                          <td
                            key={rental.id}
                            className="py-2 pr-4 pl-2 text-right whitespace-nowrap"
                          >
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
      {changing && (
        <ChangeNumber
          title={`${changing.rental.name} for ${changing.group.name}`}
          label={`Agreed rate in ${rupeesPer(changing.rental)}`}
          hint={`Leave empty for the normal price, ${price(changing.rental)}.`}
          name="rupees"
          start={asRupees(rateOf(changing.group, changing.rental))}
          schema={groupRateInput}
          extra={{ groupId: changing.group.id, rentalTypeId: changing.rental.id }}
          path="/group-rates"
          onClose={() => setChanging(null)}
        />
      )}
    </section>
  );
}

/** One number to change, checked with the same rule the server uses. */
function ChangeNumber(props: {
  title: string;
  label: string;
  hint: string;
  name: string;
  start: string;
  schema: z.ZodType<object>;
  extra?: object;
  path: string;
  onClose: () => void;
}) {
  const { name, schema, extra, path, onClose } = props;
  const { values, set, errors, check } = useForm<Record<string, string>>({ [name]: props.start });
  const save = useSave((input: object) => api.put(path, input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(schema, { ...extra, [name]: values[name]?.trim() });
    if (input) save.mutate(input);
  };
  return (
    <Dialog title={props.title} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label={props.label}
          hint={props.hint}
          inputMode="decimal"
          value={values[name]}
          onChange={(event) => set(name, event.target.value)}
          error={errors[name]}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save
        </Button>
      </form>
    </Dialog>
  );
}
