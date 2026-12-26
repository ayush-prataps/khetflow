import { useQuery } from '@tanstack/react-query';
import { count, phoneNumber } from '@shared/format.ts';
import { MACHINE_TYPES, type MachineType } from '@shared/labels.ts';
import { BighaSizes, GroupRates, NormalPrices } from '../components/Prices.tsx';
import { Loaded, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { Fleet } from '../lib/types.ts';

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
          <div className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
            <NormalPrices />
            <BighaSizes />
          </div>
          <GroupRates />
        </>
      )}
    </Loaded>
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
