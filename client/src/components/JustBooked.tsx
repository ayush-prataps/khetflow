import { useLocation, useNavigate } from 'react-router';
import { X } from 'lucide-react';
import { count, day, phoneNumber, time, weekday } from '@shared/format.ts';
import { dayOf } from '@shared/days.ts';
import type { BookingSaved } from '../lib/types.ts';
import { ButtonLink, PhoneMessage } from './ui.tsx';

const dayTime = (start: string) => `${weekday(start)} ${day(start)}, ${time(start)}`;

/** After booking, the office lands where the work now stands: the calendar, or the tools. */
export function useShowBooked() {
  const navigate = useNavigate();
  return (booked: BookingSaved[]) => {
    const start = booked[0]?.time?.start;
    void navigate(start ? `/calendar?day=${dayOf(start)}` : '/tools', { state: { booked } });
  };
}

/** The bookings that were just made, if that is how the office came to this page. */
export function useJustBooked(): BookingSaved[] {
  const state = useLocation().state as { booked?: BookingSaved[] } | null;
  return state?.booked ?? [];
}

/** Says what was booked and planned, until it is closed or the office moves on. */
export function JustBooked() {
  const booked = useJustBooked();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [first] = booked;
  if (!first) return null;
  const one = booked.length === 1;
  return (
    <section role="status" className="border-leaf bg-leaf-light mb-6 rounded-lg border px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <h2>
          {!one
            ? `Booked and planned for ${count(booked.length, 'family', 'families')}`
            : first.time
              ? `Booked and planned: ${first.farmer}, ${dayTime(first.time.start)}`
              : `Booked: ${first.farmer}, number ${first.turn} in line`}
        </h2>
        <button
          type="button"
          aria-label="Close"
          onClick={() => void navigate(pathname + search, { replace: true })}
          className="text-soft hover:text-ink -m-2 p-3"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <p>
        {!one
          ? 'Each family has its own time, machine and operator.'
          : first.time
            ? `${first.rental}: ${first.time.machines.join(' and ')} with ${first.time.operator}. Booking ${first.token}.`
            : `${first.rental}. Booking ${first.token}.`}
      </p>
      <details className="mt-1">
        <summary className="text-leaf min-h-8 cursor-pointer font-medium">
          {one ? `Hindi message to ${phoneNumber(first.phone)}` : 'See the time of each family'}
        </summary>
        {one ? (
          <div className="mt-1 *:bg-white">
            <PhoneMessage body={first.message} />
          </div>
        ) : (
          <ul className="mt-1 max-h-72 overflow-y-auto">
            {booked.map((row) => (
              <li key={row.id} className="flex flex-wrap gap-x-4 py-1">
                <span className="min-w-44 font-medium tabular-nums">
                  {dayTime(row.time!.start)}
                </span>
                {row.farmer}, {phoneNumber(row.phone)}
              </li>
            ))}
          </ul>
        )}
        <p className="text-soft mt-1 text-sm">
          Simulated: messages are kept in Messages and do not reach a real phone.
        </p>
      </details>
      <div className="mt-3 flex flex-wrap gap-2">
        <ButtonLink to="/requests">Next call</ButtonLink>
        <ButtonLink to="/book" look="plain">
          New booking
        </ButtonLink>
      </div>
    </section>
  );
}
