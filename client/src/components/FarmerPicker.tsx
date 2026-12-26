import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { phoneNumber } from '@shared/format.ts';
import { phone as phoneCheck } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import type { Farmer, FarmerList } from '../lib/types.ts';
import { FarmerForm } from './FarmerForm.tsx';
import { TextBox } from './form.tsx';
import { Button, Loaded } from './ui.tsx';

/** Finds a farmer by phone, name or village, or adds a new one without leaving the page. */
export function FarmerPicker({
  startWith = '',
  onPick,
}: {
  startWith?: string;
  onPick: (farmerId: number) => void;
}) {
  const [search, setSearch] = useState(startWith);
  const [adding, setAdding] = useState(false);
  const ready = search.trim().length >= 3;
  const found = useQuery({
    queryKey: ['farmers', 'pick', search],
    queryFn: () => api.get<FarmerList>(`/farmers?search=${encodeURIComponent(search)}`),
    enabled: ready,
  });
  if (adding) {
    return (
      <div className="border-line space-y-4 rounded-xl border p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2>New farmer</h2>
          <Button look="quiet" onClick={() => setAdding(false)}>
            Search again
          </Button>
        </div>
        <FarmerForm phone={phoneCheck.safeParse(search).data} onSaved={onPick} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <TextBox
        label="Who is it for?"
        type="search"
        autoFocus
        placeholder="Phone number, name or village"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {ready && (
        <Loaded query={found} rows={2}>
          {({ rows }) => (
            <ul className="border-line divide-line divide-y rounded-lg border">
              {rows.slice(0, 6).map((farmer) => (
                <FarmerOption key={farmer.id} farmer={farmer} onPick={onPick} />
              ))}
              <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="text-soft">
                  {rows.length ? 'Someone else?' : 'No farmer saved with this yet.'}
                </span>
                <Button look="quiet" onClick={() => setAdding(true)}>
                  Add new farmer
                </Button>
              </li>
            </ul>
          )}
        </Loaded>
      )}
    </div>
  );
}

const FarmerOption = ({ farmer, onPick }: { farmer: Farmer; onPick: (id: number) => void }) => (
  <li>
    <button
      type="button"
      onClick={() => onPick(farmer.id)}
      className="hover:bg-shade flex w-full flex-wrap justify-between gap-x-4 px-4 py-3 text-left"
    >
      <span>
        <span className="font-medium">{farmer.name}</span>, {farmer.village}
      </span>
      <span className="text-soft tabular-nums">{phoneNumber(farmer.phone)}</span>
    </button>
  </li>
);
