import { useMutation } from '@tanstack/react-query';
import { CircleAlert, CloudUpload } from 'lucide-react';
import { Link, Route, Routes, useParams } from 'react-router';
import { acres, count, day, time, weekday } from '@shared/format.ts';
import { JOB_STATUS } from '@shared/labels.ts';
import { dayOf } from '@shared/plan.ts';
import { Brand, logOut } from '../components/Shell.tsx';
import { BIG, Button, ButtonLink, Empty, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { dayFromToday } from '../lib/hooks.ts';
import { useMyJobs, type JobOnPhone } from '../lib/myJobs.ts';
import { dropSteps, type Step } from '../lib/outbox.ts';
import type { User } from '../lib/types.ts';
import { JobSheetPage } from './JobSheetPage.tsx';

/** Everything an operator sees: their jobs, and one job sheet at a time. Made for a phone. */
export function OperatorApp({ user }: { user: User }) {
  const jobs = useMyJobs(user.id);
  return (
    <>
      <header className="border-line flex items-center justify-between border-b px-4 py-2">
        <Brand />
        {/* Leaving now would hide what is still waiting to be sent. */}
        <Button look="plain" disabled={jobs.steps.length > 0} onClick={logOut}>
          Log out
        </Button>
      </header>
      <WaitingNote steps={jobs.steps} offline={!!jobs.error} />
      <main className="mx-auto max-w-lg px-4 pt-5 pb-16">
        <Loaded query={jobs} rows={4}>
          {(list) => (
            <Routes>
              <Route path="jobs/:id" element={<OneJob jobs={list} user={user} />} />
              <Route path="*" element={<MyJobs jobs={list} user={user} steps={jobs.steps} />} />
            </Routes>
          )}
        </Loaded>
      </main>
    </>
  );
}

/** Always says whether everything has reached the office. */
function WaitingNote({ steps, offline }: { steps: Step[]; offline: boolean }) {
  const refused = steps.filter((step) => step.problem).length;
  const waiting = steps.filter((step) => !step.problem && !step.sent).length;
  if (!refused && !waiting && !offline) return null;
  return (
    <p
      role="status"
      className={`flex items-center justify-center gap-2 px-4 py-2 font-medium ${refused ? 'bg-brick-light text-brick' : 'bg-mustard-light text-mustard'}`}
    >
      {refused ? (
        <CircleAlert className="size-5 shrink-0" aria-hidden />
      ) : (
        <CloudUpload className="size-5 shrink-0" aria-hidden />
      )}
      {refused
        ? 'The office did not accept an entry'
        : waiting
          ? `${count(waiting, 'entry', 'entries')} saved, waiting for network`
          : 'No connection. You can keep working.'}
    </p>
  );
}

function OneJob({ jobs, user }: { jobs: JobOnPhone[]; user: User }) {
  const id = Number(useParams().id);
  const job = jobs.find((one) => one.id === id);
  if (job) return <JobSheetPage key={id} job={job} user={user} />;
  return (
    <Empty title="This job is not on your list any more.">
      <p>The office may have changed the plan.</p>
      <ButtonLink to="/" className="mt-3">
        See my jobs
      </ButtonLink>
    </Empty>
  );
}

function MyJobs({ jobs, user, steps }: { jobs: JobOnPhone[]; user: User; steps: Step[] }) {
  const today = dayFromToday();
  const open = jobs.filter((job) => job.status === 'PLANNED' || job.status === 'STARTED');
  const groups = [
    {
      title: 'To do',
      jobs: open.filter((job) => dayOf(job.planned_start) <= today),
    },
    { title: 'Next days', jobs: open.filter((job) => dayOf(job.planned_start) > today) },
    { title: 'Finished today', jobs: jobs.filter((job) => !open.includes(job)) },
  ];
  return (
    <>
      <PageHeader
        title="My jobs"
        note={`${user.name}, ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}
      />
      {steps
        .filter((step) => step.problem && !jobs.some((job) => job.id === step.jobId))
        .map((step) => (
          <LostJob key={step.key} step={step} />
        ))}
      {!groups[0]!.jobs.length && (
        <div className="mb-8">
          <Empty title="Nothing to do today.">New jobs from the office appear here.</Empty>
        </div>
      )}
      {groups.map(
        (group) =>
          group.jobs.length > 0 && (
            <section key={group.title} className="mb-8">
              <h2 className="mb-2">{group.title}</h2>
              <ul className="space-y-3">
                {group.jobs.map((job) => (
                  <JobCard key={job.id} job={job} today={today} />
                ))}
              </ul>
            </section>
          ),
      )}
    </>
  );
}

/** An entry for a job the office has moved to someone else while this phone had no network. */
function LostJob({ step }: { step: Step }) {
  const remove = useMutation({ mutationFn: () => dropSteps(step.jobId) });
  return (
    <div className="bg-brick-light mb-6 space-y-3 rounded-lg p-4">
      <p className="text-brick font-medium">
        Your entry of {time(new Date(step.savedAt))} was not accepted: {step.problem}
      </p>
      <p>If you did this work, call the office before you remove it.</p>
      <Button look="plain" className={BIG} busy={remove.isPending} onClick={() => remove.mutate()}>
        Remove it
      </Button>
    </div>
  );
}

const TONES = { PLANNED: 'calm', STARTED: 'good', HELD: 'wait', DONE: 'good' } as const;

function JobCard({ job, today }: { job: JobOnPhone; today: string }) {
  const on = dayOf(job.planned_start);
  return (
    <li>
      <Link
        to={`/jobs/${job.id}`}
        className={`block rounded-xl border p-4 ${job.status === 'STARTED' ? 'border-leaf bg-leaf-light' : 'border-line hover:bg-shade'}`}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="text-xl font-semibold">
            {on !== today && `${weekday(on)} ${day(on)}, `}
            {time(job.planned_start)}
          </span>
          {job.status !== 'PLANNED' && <Tag tone={TONES[job.status]}>{JOB_STATUS[job.status]}</Tag>}
        </span>
        <span className="mt-1 block text-lg font-medium">
          {job.farmer}, {job.village}
        </span>
        <span className="text-soft block">
          {job.rental}, {acres(job.booked_acres!)}
        </span>
        <span className="text-soft block">{job.machines.map((one) => one.code).join(' and ')}</span>
      </Link>
    </li>
  );
}
