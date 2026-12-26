import type { ReactNode } from 'react';
import { day } from '@shared/format.ts';
import { PLAN_AHEAD_DAYS } from '@shared/plan.ts';
import { dayFromToday, GIVE_TIMES } from '../lib/hooks.ts';
import type { BookingSaved } from '../lib/types.ts';
import { ButtonLink } from './ui.tsx';

/** What comes after a booking: giving it a day and time, unless it is a tool or too far away. */
export function AfterBooking(props: {
  who: string;
  timeGivenFrom: BookingSaved['timeGivenFrom'];
  children?: ReactNode;
}) {
  const { who, timeGivenFrom } = props;
  const now = !!timeGivenFrom && timeGivenFrom <= dayFromToday();
  return (
    <div className="my-6">
      {timeGivenFrom && (
        <p className="mb-3 font-medium">
          {now
            ? `${who} still needs a day and time.`
            : `${who} can be given a time from ${day(timeGivenFrom)}, ${PLAN_AHEAD_DAYS} days before the work.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {now && <ButtonLink to={GIVE_TIMES}>Give a time</ButtonLink>}
        <ButtonLink to="/requests" look={now ? 'plain' : 'primary'}>
          Next request
        </ButtonLink>
        {props.children}
      </div>
    </div>
  );
}
