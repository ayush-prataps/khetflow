import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { PhoneMissed } from 'lucide-react';
import { newRequestInput } from '@shared/schemas.ts';
import { Choices, Dialog, PhoneBox } from '../components/form.tsx';
import { QuickRequest } from '../components/QuickRequest.tsx';
import { RequestItem } from '../components/RequestItem.tsx';
import { Button, Empty, ErrorNote, Loaded, PageHeader, Pager } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import type { RequestList } from '../lib/types.ts';

const LISTS = { NEW: 'To call back', BOOKED: 'Booked', CLOSED: 'Closed' };

export function RequestsPage() {
  const [status, setStatus] = useState<keyof typeof LISTS>('NEW');
  const [page, setPage] = useState(1);
  const [ringing, setRinging] = useState(false);
  const requests = useQuery({
    queryKey: ['requests', status, page],
    queryFn: () => api.get<RequestList>(`/requests?status=${status}&page=${page}`),
    refetchInterval: 15_000,
  });
  return (
    <>
      <PageHeader
        title="Requests"
        note="Every call, missed call and voice note stays here until it is booked or closed."
      >
        <Button look="plain" onClick={() => setRinging(true)}>
          <PhoneMissed className="size-4" aria-hidden /> Try a missed call
        </Button>
      </PageHeader>
      <div className="bg-shade rounded-xl p-4 sm:p-5">
        <QuickRequest />
      </div>
      <div className="mt-8">
        <Choices
          label="Show"
          value={status}
          options={LISTS}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
      </div>
      <Loaded query={requests}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <>
              <ul className="mt-2">
                {rows.map((request) => (
                  <RequestItem key={request.id} request={request} />
                ))}
              </ul>
              <Pager {...{ page, pageSize, total, onPage: setPage }} />
            </>
          ) : (
            <div className="mt-4">
              <Empty title={status === 'NEW' ? 'Nobody to call back.' : 'Nothing here yet.'} />
            </div>
          )
        }
      </Loaded>
      {ringing && <MissedCallDialog onClose={() => setRinging(false)} />}
    </>
  );
}

/** Stands in for the phone line, which is simulated in this version. */
function MissedCallDialog({ onClose }: { onClose: () => void }) {
  const { values, set, errors, check } = useForm({ phone: '' });
  const ring = useSave((input: object) => api.post('/requests', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(newRequestInput, { ...values, source: 'MISSED_CALL' });
    if (input) ring.mutate(input);
  };
  return (
    <Dialog title="Try a missed call" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-soft">
          Simulated: no real phone line is connected. This saves the call exactly as a phone line
          would.
        </p>
        <PhoneBox
          label="Calling from"
          autoFocus
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={errors.phone}
        />
        <ErrorNote error={ring.error} />
        <Button type="submit" busy={ring.isPending}>
          Ring and hang up
        </Button>
      </form>
    </Dialog>
  );
}
