import { count, day, phoneNumber, time, weekday } from '@shared/format.ts';
import type { Moved } from '../lib/types.ts';

const when = (at: string) => `${weekday(at)} ${day(at)}, ${time(at)}`;

/** What rain, an absent operator or a breakdown did to the bookings. Shown right after saving. */
export function MovedJobs({ result }: { result: Moved }) {
  const { moved, cancelled, sameTime } = result;
  if (!moved.length && !cancelled.length)
    return (
      <p>
        {sameTime
          ? `Saved. ${count(sameTime, 'job')} kept the same time with another machine or operator. No farmer had to be told.`
          : 'Saved. No job was booked in this time.'}
      </p>
    );
  return (
    <div className="space-y-5">
      <p className="text-soft">
        Each farmer below got one Hindi message (simulated). Nobody else&apos;s time changed.
        {sameTime > 0 &&
          ` ${count(sameTime, 'job')} kept the same time with another machine or operator.`}
      </p>
      {moved.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">{count(moved.length, 'farmer')} with a new time</h3>
          <ul className="border-line divide-line divide-y border-y">
            {moved.map((one) => (
              <li key={one.bookingId} className="py-2">
                <p className="font-medium">
                  {one.farmer}, {one.village}
                </p>
                <p>
                  <s className="text-soft">{when(one.before)}</s>{' '}
                  <span className="text-leaf-dark font-medium">{when(one.after!.start)}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {cancelled.length > 0 && (
        <section>
          <h3 className="text-brick mb-1 font-medium">
            {count(cancelled.length, 'booking')} cancelled: the next 7 days are full
          </h3>
          <ul className="border-line divide-line divide-y border-y">
            {cancelled.map((one) => (
              <li key={one.bookingId} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span className="font-medium">
                  {one.farmer}, {one.village}
                </span>
                <a href={`tel:${one.phone}`} className="text-leaf tabular-nums">
                  {phoneNumber(one.phone)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
