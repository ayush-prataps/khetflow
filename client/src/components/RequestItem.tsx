import { useState } from 'react';
import { Footprints, MicVocal, Phone, PhoneMissed, Smartphone } from 'lucide-react';
import { minutesSince, phoneNumber, timeAgo } from '@shared/format.ts';
import { SOURCES, type Source } from '@shared/labels.ts';
import { api } from '../lib/api.ts';
import type { RequestRow } from '../lib/types.ts';
import { ReasonDialog } from './ReasonDialog.tsx';
import { Button, ButtonLink, Tag } from './ui.tsx';

const ICONS = {
  CALL: Phone,
  MISSED_CALL: PhoneMissed,
  VOICE_NOTE: MicVocal,
  WALK_IN: Footprints,
  FARMER_PAGE: Smartphone,
};
const LONG_WAIT_MINUTES = 120;

export function RequestItem({ request }: { request: RequestRow }) {
  const [closing, setClosing] = useState(false);
  const Icon = ICONS[request.source as Source];
  const waitedLong = minutesSince(request.received_at) > LONG_WAIT_MINUTES;
  const who = request.farmers.map((farmer) => `${farmer.name}, ${farmer.village}`).join(' or ');

  return (
    <li className="border-line flex flex-wrap items-center gap-x-4 gap-y-3 border-b py-4 last:border-0">
      <Icon className="text-soft size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{who || 'New number'}</p>
        <p className="text-soft flex flex-wrap items-center gap-x-2">
          <a
            href={`tel:${request.phone}`}
            className="tabular-nums underline-offset-2 hover:underline"
          >
            {phoneNumber(request.phone)}
          </a>
          <span>
            {SOURCES[request.source as Source]}
            {request.times_called > 1 && `, rang ${request.times_called} times`}
          </span>
        </p>
        {request.note && <p className="mt-1">{request.note}</p>}
        {request.audio_file_id && (
          <audio
            controls
            preload="none"
            src={`/api/files/${request.audio_file_id}`}
            className="mt-2 h-10 w-full max-w-xs"
          />
        )}
        {request.closed_reason && <p className="mt-1">Closed: {request.closed_reason}</p>}
      </div>
      {request.status === 'NEW' ? (
        <>
          <Tag tone={waitedLong ? 'bad' : 'wait'}>{timeAgo(request.received_at)}</Tag>
          <div className="flex gap-2">
            <ButtonLink to={`/book?request=${request.id}`}>Book</ButtonLink>
            <Button look="plain" onClick={() => setClosing(true)}>
              Close
            </Button>
          </div>
        </>
      ) : (
        <p className="text-soft text-sm">
          {request.status === 'BOOKED' ? 'Booked' : 'Closed'} by{' '}
          {request.handled_by ?? 'the farmer'},{timeAgo(request.handled_at!)}
        </p>
      )}
      {closing && (
        <ReasonDialog
          title="Close without a booking?"
          note="The request leaves the list, but the reason is kept."
          examples={[
            'Only asking the price',
            'Hired from someone else',
            'Wrong number',
            'Already booked',
          ]}
          action="Close request"
          save={(reason) => api.post(`/requests/${request.id}/close`, { reason })}
          onClose={() => setClosing(false)}
        />
      )}
    </li>
  );
}
