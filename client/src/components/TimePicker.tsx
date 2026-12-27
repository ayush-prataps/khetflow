import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CloudRain } from 'lucide-react';
import { day, time, weekday } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { dayFromToday } from '../lib/hooks.ts';
import type { FreeDay } from '../lib/types.ts';
import { TextBox } from './form.tsx';
import { Loaded } from './ui.tsx';

/**
 * The first free time on each of the next seven days. The earliest is chosen already,
 * so most bookings need no choice at all.
 */
export function useTimes(ask: { rentalTypeId: number | null; fieldId: number | null }) {
  const [from, setFrom] = useState(dayFromToday());
  const [day, choose] = useState<string | null>(null);
  const { rentalTypeId, fieldId } = ask;
  const query = useQuery({
    queryKey: ['times', rentalTypeId, fieldId, from],
    queryFn: () =>
      api.get<FreeDay[]>(`/times?rentalTypeId=${rentalTypeId}&fieldId=${fieldId}&from=${from}`),
    enabled: !!rentalTypeId && !!fieldId && !!from,
    placeholderData: keepPreviousData,
    // Others are booking too.
    refetchInterval: 20_000,
  });
  const free = query.data?.filter((one) => one.free) ?? [];
  const picked = free.find((one) => one.day === day) ?? free[0];
  return { query, from, setFrom, choose, picked };
}

export function TimePicker(props: { times: ReturnType<typeof useTimes> }) {
  const { query, from, setFrom, choose, picked } = props.times;
  return (
    <fieldset>
      <legend className="mb-1 font-medium">When?</legend>
      <p className="text-soft mb-2 text-sm">
        The first free time on each day. The earliest is already chosen.
      </p>
      <Loaded query={query} rows={2}>
        {(days) => (
          <>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {days.map((one) => (
                <label
                  key={one.day}
                  className="border-line has-checked:border-leaf has-checked:bg-leaf-light has-checked:ring-leaf has-focus-visible:outline-leaf has-disabled:bg-shade has-disabled:text-soft flex min-h-16 cursor-pointer flex-col items-center justify-center rounded-lg border px-1 py-2 text-center leading-snug has-checked:ring-1 has-focus-visible:outline-2 has-disabled:cursor-default"
                >
                  <input
                    type="radio"
                    name="day"
                    className="sr-only"
                    checked={picked?.day === one.day}
                    disabled={!one.free}
                    onChange={() => choose(one.day)}
                  />
                  <span className="text-sm">
                    {one.day === dayFromToday() ? 'Today' : `${weekday(one.day)} ${day(one.day)}`}
                  </span>
                  <span className="flex items-center gap-1 font-semibold">
                    {one.free ? (
                      time(one.free.start)
                    ) : one.rain ? (
                      <>
                        <CloudRain className="size-4" aria-hidden /> Rain
                      </>
                    ) : (
                      'Full'
                    )}
                  </span>
                </label>
              ))}
            </div>
            {!picked && (
              <p className="text-brick mt-2">
                Everything is full on these days. Choose a later date.
              </p>
            )}
          </>
        )}
      </Loaded>
      <div className="mt-3 max-w-56">
        <TextBox
          label="Show days from"
          type="date"
          min={dayFromToday()}
          value={from}
          onChange={(event) => {
            setFrom(event.target.value);
            choose(null);
          }}
        />
      </div>
    </fieldset>
  );
}
