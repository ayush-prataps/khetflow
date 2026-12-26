import { useState } from 'react';
import { Check, PhoneIncoming } from 'lucide-react';
import { acres, count, day, timeAgo, weekday } from '@shared/format.ts';
import { PLAN_AHEAD_DAYS } from '@shared/plan.ts';
import { Dialog } from '../components/form.tsx';
import { QuickRequest } from '../components/QuickRequest.tsx';
import { Button, ButtonLink, Loaded, PageHeader } from '../components/ui.tsx';
import { GIVE_TIMES, useToday } from '../lib/hooks.ts';
import type { TodayView } from '../lib/types.ts';

/** The day's work in order. The first step with something to do has the green button. */
export function TodayPage() {
  const today = useToday();
  const [calling, setCalling] = useState(false);
  const booked = today.data?.booked;
  return (
    <>
      <PageHeader
        title={`Today, ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}
        note={
          booked &&
          (booked.bookings
            ? `${count(booked.bookings, 'booking')} made today for ${count(booked.farmers, 'farmer')}, ${acres(booked.acres)}`
            : 'No bookings made yet today')
        }
      >
        <Button look="plain" onClick={() => setCalling(true)}>
          <PhoneIncoming className="size-5" aria-hidden /> New call
        </Button>
      </PageHeader>
      <Loaded query={today} rows={3}>
        {(view) => {
          const steps = stepsOf(view);
          const next = steps.find((step) => step.number > 0);
          return (
            <ol className="border-line divide-line divide-y border-y">
              {steps.map((step) => (
                <StepRow key={step.action} step={step} isNext={step === next} />
              ))}
            </ol>
          );
        }}
      </Loaded>
      {calling && (
        <Dialog title="New call" onClose={() => setCalling(false)}>
          <QuickRequest />
        </Dialog>
      )}
    </>
  );
}

interface Step {
  number: number;
  title: string;
  note: string;
  action: string;
  to: string;
}

function stepsOf({ requests, needTime, days, held }: TodayView): Step[] {
  const [today, ...later] = days;
  const jobs = today!.jobs;
  const nextDay = later.find((one) => one.jobs > 0);
  const { working, finished } = today!;
  return [
    {
      number: requests.open,
      title: requests.open
        ? `${requests.open === 1 ? 'person' : 'people'} to call back`
        : 'Nobody to call back',
      note: requests.longestWaitSince
        ? `The first one called ${timeAgo(requests.longestWaitSince)}`
        : 'New calls and missed calls appear here by themselves',
      action: 'Call back',
      to: '/requests',
    },
    {
      number: needTime.now,
      title: needTime.now
        ? `${needTime.now === 1 ? 'booking needs' : 'bookings need'} a time`
        : 'No booking needs a time',
      note: needTime.now
        ? 'Whoever asked first gets a time first'
        : needTime.later
          ? `${count(needTime.later, 'booking')} for later, given a time ${PLAN_AHEAD_DAYS} days before`
          : 'New bookings appear here by themselves',
      action: 'Give times',
      to: needTime.now ? GIVE_TIMES : `/bookings?list=${needTime.later ? 'LATER' : 'HAS_TIME'}`,
    },
    {
      number: jobs,
      title: jobs
        ? `${jobs === 1 ? 'job' : 'jobs'} today`
        : today!.rain
          ? 'No jobs today, rain'
          : 'No jobs today',
      note:
        working || finished
          ? [working && `${working} working now`, finished && `${finished} finished`]
              .filter(Boolean)
              .join(', ')
          : jobs || !nextDay
            ? 'Rain, or an operator away? Change it here'
            : `Next: ${count(nextDay.jobs, 'job')} on ${weekday(nextDay.day)} ${day(nextDay.day)}`,
      action: 'See the plan',
      to: jobs || !nextDay ? '/plan' : `/plan?day=${nextDay.day}`,
    },
    {
      number: held,
      title: held
        ? `${held === 1 ? 'finished job' : 'finished jobs'} to settle`
        : 'No finished job to settle',
      note: held
        ? 'The farmer did not confirm. Call, agree, then it goes on the bill'
        : 'If a farmer does not confirm, the job appears here',
      action: 'Settle',
      to: '/bills',
    },
  ];
}

const StepRow = ({ step, isNext }: { step: Step; isNext: boolean }) => (
  <li className="grid grid-cols-[3rem_1fr] items-center gap-x-4 gap-y-3 py-5 sm:grid-cols-[3rem_1fr_auto]">
    <span className="flex justify-end text-3xl font-semibold tabular-nums">
      {step.number || <Check className="text-leaf size-8" aria-hidden />}
    </span>
    <div>
      <h2>{step.title}</h2>
      <p className="text-soft">{step.note}</p>
    </div>
    <ButtonLink
      to={step.to}
      look={isNext ? 'primary' : 'plain'}
      className="col-start-2 justify-self-start sm:col-start-3 sm:min-w-36"
    >
      {step.number || step.to.startsWith('/plan')
        ? step.action
        : step.to === '/bills'
          ? 'See the bills'
          : 'See the list'}
    </ButtonLink>
  </li>
);
