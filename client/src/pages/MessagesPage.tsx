import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { dayAndTime, phoneNumber } from '@shared/format.ts';
import { Empty, Loaded, PageHeader, Pager, PhoneMessage, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import type { MessageList } from '../lib/types.ts';

const STATUS = {
  SENT: ['good', 'Sent, simulated'],
  WAITING: ['wait', 'Waiting to send'],
  FAILED: ['bad', 'Not sent'],
} as const;

export function MessagesPage() {
  const [page, setPage] = useState(1);
  const messages = useQuery({
    queryKey: ['messages', page],
    queryFn: () => api.get<MessageList>(`/messages?page=${page}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
  return (
    <>
      <PageHeader
        title="Messages"
        note="The Hindi confirmation sent for each booking. Sending is simulated, so nothing reaches a real phone."
      />
      <Loaded query={messages}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <>
              <ul className="space-y-6">
                {rows.map((message) => {
                  const [tone, label] = STATUS[message.status as keyof typeof STATUS];
                  return (
                    <li key={message.id} className="grid gap-2 md:grid-cols-[14rem_1fr]">
                      <div>
                        {message.farmer_id ? (
                          <Link
                            to={`/farmers/${message.farmer_id}`}
                            className="font-medium hover:underline"
                          >
                            {message.farmer}
                          </Link>
                        ) : (
                          <p className="font-medium">{phoneNumber(message.to_phone)}</p>
                        )}
                        {message.farmer_id && (
                          <p className="text-soft tabular-nums">{phoneNumber(message.to_phone)}</p>
                        )}
                        <p className="text-soft mb-1">{dayAndTime(message.created_at)}</p>
                        <Tag tone={tone}>{label}</Tag>
                      </div>
                      <PhoneMessage body={message.body} />
                    </li>
                  );
                })}
              </ul>
              <Pager {...{ page, pageSize, total, onPage: setPage }} />
            </>
          ) : (
            <Empty title="No messages yet." />
          )
        }
      </Loaded>
    </>
  );
}
