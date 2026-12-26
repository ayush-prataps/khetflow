import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router';
import { dayAndTime, hours, litres } from '@shared/format.ts';
import { MACHINE_TYPES } from '@shared/labels.ts';
import { Empty, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { DieselMachine } from '../lib/types.ts';

const oneDecimal = (value: number) => Number(value.toFixed(1));

/** Answers "where did the diesel go": which machine used too much, and for which jobs. */
export function DieselPage() {
  const week = useQuery({
    queryKey: ['diesel'],
    queryFn: () => api.get<DieselMachine[]>('/diesel'),
    refetchInterval: 30_000,
  });
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Diesel"
        note="The last 7 days. Does the work explain the diesel each machine was given?"
      />
      <Loaded query={week}>
        {(machines) =>
          machines.length ? (
            <>
              <HowToRead machines={machines} />
              <ul className="border-line divide-line divide-y border-y">
                {machines.map((machine) => (
                  <MachineRow key={machine.id} machine={machine} />
                ))}
              </ul>
              <p className="text-soft mt-3">
                One full tank can last for several jobs, so compare the whole week, not a single
                job.
              </p>
            </>
          ) : (
            <Empty title="No diesel in the last 7 days.">
              Operators add it on their phone, on the job sheet.
            </Empty>
          )
        }
      </Loaded>
    </div>
  );
}

function HowToRead({ machines }: { machines: DieselMachine[] }) {
  const normal = new Map(machines.map((one) => [one.type, one.normal]));
  return (
    <div className="bg-shade mb-5 rounded-lg px-4 py-3">
      <p className="font-medium">Litres filled ÷ hours the engine ran = litres an hour</p>
      {[...normal].map(([type, perHour]) => (
        <p key={type} className="text-soft">
          {perHour
            ? `${MACHINE_TYPES[type]} normally use about ${oneDecimal(perHour)} litres an hour.`
            : `${MACHINE_TYPES[type]}: too few at work this week to say what is normal.`}
        </p>
      ))}
    </div>
  );
}

function MachineRow({ machine }: { machine: DieselMachine }) {
  const { perHour, normal, needed, tooMuch } = machine;
  return (
    <li>
      <details open={tooMuch} className="group py-3">
        <summary className="hover:bg-shade -mx-2 grid cursor-pointer list-none grid-cols-[1fr_auto_auto] gap-x-3 rounded-lg px-2 py-1 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2 text-lg font-semibold">
            {machine.code}
            {perHour && normal && (
              <Tag tone={tooMuch ? 'wait' : 'good'}>{tooMuch ? 'Check' : 'Normal'}</Tag>
            )}
          </span>
          <span className="text-right text-lg font-semibold tabular-nums">
            {perHour && `${oneDecimal(perHour)} litres an hour`}
          </span>
          <ChevronDown
            className="text-soft mt-1 size-5 transition-transform group-open:rotate-180"
            aria-hidden
          />
          <span className="text-soft col-span-3">
            {machine.hours
              ? `${litres(machine.litres)} filled, engine ran ${hours(machine.hours)}`
              : 'No finished job yet'}
          </span>
          {tooMuch && (
            <span className="text-mustard col-span-3 font-medium">
              This much work normally needs about {litres(needed!)}. It got{' '}
              {litres(Math.round(machine.litres - needed!))} more.
            </span>
          )}
        </summary>
        <ul className="border-line mt-3 space-y-3 border-l-2 pl-4">
          {machine.work.map((job) => (
            <li key={job.id}>
              <Link to={`/jobs/${job.id}`} className="text-leaf font-medium">
                {job.farmer}, {job.village}
              </Link>
              <p className={job.tooMuch ? 'text-mustard font-medium' : undefined}>
                {job.litres ? litres(job.litres) : 'No diesel'} for{' '}
                {job.hours === null ? 'a job not finished yet' : `${hours(job.hours)} of work`}
              </p>
              {job.fills.map((fill) => (
                <p key={fill.id} className="text-soft">
                  {job.fills.length > 1 && `${litres(fill.litres)} on `}
                  {dayAndTime(fill.filled_at)}, by {fill.operator}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
