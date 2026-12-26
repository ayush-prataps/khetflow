import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CloudRain } from 'lucide-react';
import { day, time, weekday } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { dayFromToday } from '../lib/hooks.ts';
import type { FreeDay, OwnFreeDay } from '../lib/types.ts';
import { TextBox } from './form.tsx';
import { Loaded } from './ui.tsx';

/** The office also sees which machines and operator would come. */
type AnyDay = OwnFreeDay & { free: FreeDay['free'] | OwnFreeDay['free'] };

/**
 * The first free time on each of the next seven days. The earliest is chosen already,
 * so most bookings need no choice at all.
 */
export function useTimes<Day extends AnyDay>(
  path: '/times' | '/farmer-page/times',
  ask: { rentalTypeId: number | null; fieldId: number | null },
) {
  const [from, setFrom] = useState(dayFromToday());
  const [day, choose] = useState<string | null>(null);
  const { rentalTypeId, fieldId } = ask;
  const query = useQuery({
    queryKey: ['times', path, rentalTypeId, fieldId, from],
    queryFn: () =>
      api.get<Day[]>(`${path}?rentalTypeId=${rentalTypeId}&fieldId=${fieldId}&from=${from}`),
    enabled: !!rentalTypeId && !!fieldId && !!from,
    placeholderData: keepPreviousData,
    // Others are booking too.
    refetchInterval: 20_000,
  });
  const free = query.data?.filter((one) => one.free) ?? [];
  const picked = free.find((one) => one.day === day) ?? free[0];
  return { query, from, setFrom, choose, picked };
}

const ENGLISH = {
  title: 'When?',
  hint: 'The first free time on each day. The earliest is already chosen.',
  today: 'Today',
  full: 'Full',
  rain: 'Rain',
  later: 'Show days from',
  none: 'Everything is full on these days. Choose a later date.',
  day: (value: string) => `${weekday(value)} ${day(value)}`,
  time: (value: string) => time(value),
};
export type TimeWords = typeof ENGLISH;

export function TimePicker<Day extends AnyDay>(props: {
  times: ReturnType<typeof useTimes<Day>>;
  words?: TimeWords;
}) {
  const { query, from, setFrom, choose, picked } = props.times;
  const words = props.words ?? ENGLISH;
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{words.title}</legend>
      <p className="text-soft mb-2 text-sm">{words.hint}</p>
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
                    {one.day === dayFromToday() ? words.today : words.day(one.day)}
                  </span>
                  <span className="flex items-center gap-1 font-semibold">
                    {one.free ? (
                      words.time(one.free.start)
                    ) : one.rain ? (
                      <>
                        <CloudRain className="size-4" aria-hidden /> {words.rain}
                      </>
                    ) : (
                      words.full
                    )}
                  </span>
                </label>
              ))}
            </div>
            {!picked && <p className="text-brick mt-2">{words.none}</p>}
          </>
        )}
      </Loaded>
      <div className="mt-3 max-w-56">
        <TextBox
          label={words.later}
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
