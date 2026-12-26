import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { PROBLEMS } from '@shared/labels.ts';
import { api } from './api.ts';
import { loadSteps, sendSteps, useSteps, type Step } from './outbox.ts';
import type { MyJob } from './types.ts';

const TRY_AGAIN = 10_000;
const KEY = ['my-jobs'];
const readJobs = () => api.get<MyJob[]>('/my/jobs');

/** The operator's jobs as they are on this phone, with steps the office has not received yet. */
export function useMyJobs(userId: number) {
  const queries = useQueryClient();
  const steps = useSteps();
  const saved = useQuery({ queryKey: KEY, queryFn: readJobs, refetchInterval: 20_000 });
  useEffect(() => {
    const trySending = () =>
      void sendSteps(() => queries.fetchQuery({ queryKey: KEY, queryFn: readJobs, staleTime: 0 }));
    void loadSteps(userId).then(trySending);
    const timer = setInterval(trySending, TRY_AGAIN);
    window.addEventListener('online', trySending);
    document.addEventListener('visibilitychange', trySending);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', trySending);
      document.removeEventListener('visibilitychange', trySending);
    };
  }, [userId, queries]);
  // Sent as soon as it is written down, not at the next round.
  const newest = steps.at(-1)?.key;
  useEffect(() => {
    if (newest)
      void sendSteps(() => queries.fetchQuery({ queryKey: KEY, queryFn: readJobs, staleTime: 0 }));
  }, [newest, queries]);
  const jobs = useMemo(() => saved.data && withSteps(saved.data, steps), [saved.data, steps]);
  return { data: jobs, error: saved.error, refetch: saved.refetch, steps };
}

export type JobOnPhone = ReturnType<typeof withSteps>[number];

function withSteps(jobs: MyJob[], steps: Step[]) {
  const shown = jobs.map((job) => {
    const mine = steps.filter((step) => step.jobId === job.id);
    const now = { ...job, steps: mine };
    for (const step of mine) {
      if (step.problem) break;
      const at = new Date(step.savedAt).toISOString();
      if (step.kind === 'START' && job.status === 'PLANNED')
        Object.assign(now, { status: 'STARTED', meter_start: step.meterStart, started_at: at });
      if (step.kind === 'BREAKDOWN') Object.assign(now, { broken: PROBLEMS[step.wrong] });
      if (step.kind === 'PAYMENT') now.owed_paise -= Math.round(step.rupees * 100);
      if (step.kind === 'FINISH')
        Object.assign(now, {
          owed_paise: now.owed_paise + (step.answer === 'AGREED' ? step.shownAmountPaise : 0),
          status: step.answer === 'AGREED' ? 'DONE' : 'HELD',
          meter_start: step.work.meterStart,
          meter_end: step.work.meterEnd,
          area_acres: step.work.acres,
          stuck_hours: step.work.stuckHours,
          finished_at: at,
        });
    }
    return now;
  });
  // A job finished on this phone moves the meter on, even before the office knows.
  return shown.map((job) => {
    const readings = shown
      .filter((one) => one.id !== job.id && one.machines[0]?.code === job.machines[0]?.code)
      .flatMap((one) => one.meter_end ?? one.meter_start ?? []);
    const last = Math.max(job.last_reading ?? -1, ...readings);
    return { ...job, last_reading: last < 0 ? null : last };
  });
}
