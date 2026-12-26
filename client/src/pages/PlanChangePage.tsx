import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type { z } from 'zod';
import { count, day, dayAndTime, dayRange, phoneNumber } from '@shared/format.ts';
import { dayOf, PLAN_AHEAD_DAYS } from '@shared/plan.ts';
import { planChange } from '@shared/schemas.ts';
import {
  Button,
  ButtonLink,
  Empty,
  ErrorNote,
  Loaded,
  PageHeader,
  Tag,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useSave } from '../lib/hooks.ts';
import type { PlanMove, PlanPreview } from '../lib/types.ts';

type Change = z.output<typeof planChange>;

/** Shows what a change to the plan would do. Nothing is saved until the button is pressed. */
export function PlanChangePage() {
  const [address] = useSearchParams();
  const change = planChange.safeParse(Object.fromEntries(address));
  return change.success ? (
    <Preview key={address.toString()} change={change.data} search={address.toString()} />
  ) : (
    <Empty title="Something is missing in this address.">
      <ButtonLink to="/plan" look="quiet">
        Go to the plan
      </ButtonLink>
    </Empty>
  );
}

function Preview({ change, search }: { change: Change; search: string }) {
  const save = useSave((version: string) =>
    api.post<Pick<PlanPreview, 'moves' | 'sameTime'>>('/plan', { change, version }),
  );
  const preview = useQuery({
    queryKey: ['plan', 'preview', search],
    queryFn: () => api.get<PlanPreview>(`/plan/preview?${search}`),
    enabled: !save.data,
    gcTime: 0,
    // Coming back to the window must not switch the save button off just as it is pressed.
    // The server checks the plan again on saving, so an old one is never saved.
    refetchOnWindowFocus: false,
  });
  if (save.data) return <Saved moves={save.data.moves} />;
  return (
    <>
      <PageHeader
        title={preview.data?.operator ? `${preview.data.operator} away` : TITLES[change.kind]}
        note={`${explain(change)} Nothing is saved yet.`}
      />
      <Loaded query={preview}>
        {({ moves, sameTime, version }) => {
          const nothingToDo = change.kind === 'QUEUE' && !moves.length;
          if (nothingToDo)
            return (
              <Empty title={`Every booking for the next ${PLAN_AHEAD_DAYS} days has a time.`}>
                <ButtonLink to="/plan" look="quiet">
                  Back to the plan
                </ButtonLink>
              </Empty>
            );
          return (
            <>
              <p className="mb-4 font-medium">{summary(change, moves, sameTime)}</p>
              <Moves moves={moves} />
              <div className="bg-page border-line sticky bottom-14 mt-4 space-y-3 border-t py-4 lg:bottom-0">
                <ErrorNote error={save.error} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    busy={save.isPending || preview.isFetching}
                    onClick={() =>
                      save.mutate(version, {
                        onError: (error) => error.code === 'PLAN_CHANGED' && void preview.refetch(),
                      })
                    }
                  >
                    {change.kind === 'QUEUE' ? 'Save these times' : 'Save this plan'}
                  </Button>
                  <ButtonLink to="/plan" look="quiet">
                    Do not save
                  </ButtonLink>
                </div>
              </div>
            </>
          );
        }}
      </Loaded>
    </>
  );
}

const TITLES = { QUEUE: 'Give bookings a time', RAIN: 'Rain', LEAVE: 'Operator away' };

function explain(change: Change) {
  if (change.kind === 'QUEUE') return 'Whoever asked first gets a time first.';
  if (change.kind === 'RAIN')
    return `No work from ${day(change.from)}. Work starts again on ${day(change.until)}.`;
  return `Away ${dayRange(change.from, change.to)}.`;
}

function summary(change: Change, moves: PlanMove[], sameTime: number) {
  const placed = moves.filter((move) => move.after).length;
  const parts = [
    change.kind === 'QUEUE'
      ? `${count(placed, 'booking')} ${placed === 1 ? 'gets' : 'get'} a time.`
      : placed
        ? `${count(placed, 'job')} ${placed === 1 ? 'moves' : 'move'} to a new time.`
        : 'No job has to move.',
  ];
  if (sameTime)
    parts.push(
      change.kind === 'LEAVE'
        ? `${count(sameTime, 'job')} ${sameTime === 1 ? 'keeps its' : 'keep their'} time with another operator.`
        : `${count(sameTime, 'job')} ${sameTime === 1 ? 'keeps its' : 'keep their'} time.`,
    );
  const without = moves.length - placed;
  if (without)
    parts.push(
      `${count(without, 'booking')} ${without === 1 ? 'still needs' : 'still need'} a time.`,
    );
  return parts.join(' ');
}

const Moves = ({ moves, withPhones }: { moves: PlanMove[]; withPhones?: boolean }) => (
  <ul className="border-line divide-line divide-y border-t">
    {moves.map((move) => (
      <li
        key={move.bookingId}
        className="grid items-center gap-x-6 gap-y-1 py-3 md:grid-cols-[1.2fr_1.2fr_1fr]"
      >
        <div>
          <p className="font-medium">{move.farmer}</p>
          <p className="text-soft">
            {withPhones ? phoneNumber(move.phone) : `${move.village}, booking ${move.token}`}
          </p>
        </div>
        <div>
          <p className="font-medium">
            {move.after ? dayAndTime(move.after.start) : 'No free time found'}
          </p>
          <p className="text-soft">
            {move.before && `Was ${dayAndTime(move.before)}. `}
            {move.late && <Tag tone="wait">Wanted it by {day(move.wantedTo)}</Tag>}
          </p>
        </div>
        <p className="text-soft">
          {move.rental}
          {move.after && `, ${move.after.machines.join(' and ')}, ${move.after.operator}`}
        </p>
      </li>
    ))}
  </ul>
);

function Saved({ moves }: { moves: PlanMove[] }) {
  const first = moves.flatMap((move) => move.after?.start ?? []).sort()[0];
  return (
    <>
      <PageHeader
        title="Saved"
        note={
          moves.length
            ? 'Please tell these farmers their time by phone. No message is sent.'
            : 'No farmer has to be told.'
        }
      >
        <ButtonLink to={first ? `/plan?day=${dayOf(first)}` : '/plan'}>Open the plan</ButtonLink>
      </PageHeader>
      {moves.length > 0 && <Moves moves={moves} withPhones />}
    </>
  );
}
