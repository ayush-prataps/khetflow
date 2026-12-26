import { useState } from 'react';
import { Check, PhoneIncoming } from 'lucide-react';
import { acres, count, day, timeAgo, weekday } from '@shared/format.ts';
import { Dialog } from '../components/form.tsx';
import { QuickRequest } from '../components/QuickRequest.tsx';
import { Button, ButtonLink, Loaded, PageHeader } from '../components/ui.tsx';
import { useToday } from '../lib/hooks.ts';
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

function stepsOf({ requests, broken, days, held, tools }: TodayView): Step[] {
  const [today, ...later] = days;
  const jobs = today!.jobs;
  const nextDay = later.find((one) => one.jobs > 0);
  const { working, finished } = today!;
  const toolWork = tools.late + tools.toCollect;
  return [
    {
      number: requests.open,
      title: requests.open
        ? `${requests.open === 1 ? 'person' : 'people'} to call back`
        : 'Nobody to call back',
      note: requests.longestWaitSince
        ? `The first one called ${timeAgo(requests.longestWaitSince)}`
        : 'New calls and missed calls appear here by themselves',
      action: requests.open ? 'Call back' : 'See the calls',
      to: '/requests',
    },
    {
      number: broken.length,
      title: broken.length
        ? `${broken.length === 1 ? 'machine' : 'machines'} broken down`
        : 'No machine is broken',
      note: broken.length
        ? broken
            .map((one) => `${one.code} (${one.problem}), ready on ${day(one.ready_on)}`)
            .join('. ')
        : 'If an operator reports a breakdown, it appears here',
      action: 'See machines',
      to: '/machines',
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
      action: 'See calendar',
      to: jobs || !nextDay ? '/calendar' : `/calendar?day=${nextDay.day}`,
    },
    {
      number: held,
      title: held
        ? `${held === 1 ? 'finished job' : 'finished jobs'} to settle`
        : 'No finished job to settle',
      note: held
        ? 'The farmer did not confirm. Call, agree, then it goes on the bill'
        : 'If a farmer does not confirm, the job appears here',
      action: held ? 'Settle' : 'See the bills',
      to: '/bills',
    },
    {
      number: toolWork,
      title: toolWork ? `${toolWork === 1 ? 'tool' : 'tools'} to look after` : 'No tool is late',
      note: toolWork
        ? [tools.late && `${tools.late} late`, tools.toCollect && `${tools.toCollect} to hand over`]
            .filter(Boolean)
            .join(', ')
        : 'Late sprayers and pumps appear here',
      action: 'See tools',
      to: '/tools',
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
      {step.action}
    </ButtonLink>
  </li>
);
