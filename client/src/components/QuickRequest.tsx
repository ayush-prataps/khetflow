import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Paperclip } from 'lucide-react';
import { useNavigate } from 'react-router';
import { SOURCES } from '@shared/labels.ts';
import { newRequestInput, phone as phoneCheck } from '@shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import type { Farmer } from '../lib/types.ts';
import { Choices, PhoneBox, TextBox } from './form.tsx';
import { Button, ErrorNote } from './ui.tsx';

/** Farmers who book on their own page never need to be written down here. */
const { FARMER_PAGE: _own, ...REACHED_US } = SOURCES;
const EMPTY = {
  phone: '',
  source: 'CALL' as keyof typeof REACHED_US,
  note: '',
  audioFileId: null as number | null,
};

/** Saves any request with just a phone number. Type it, press Enter, done. */
export function QuickRequest() {
  const navigate = useNavigate();
  const phoneBox = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState('');
  const { values, set, errors, check, reset } = useForm(EMPTY);
  const caller = useCaller(values.phone);
  const upload = useSave(
    (file: File) => api.post<{ id: number }>('/voice-notes', file),
    ({ id }) => set('audioFileId', id),
  );
  const save = useSave((input: object) => api.post<{ id: number }>('/requests', input));

  async function submit(event: FormEvent | null, bookNow = false) {
    event?.preventDefault();
    const input = check(newRequestInput);
    if (!input) return phoneBox.current?.focus();
    const { id } = await save.mutateAsync(input).catch(() => ({ id: 0 }));
    if (!id) return;
    if (bookNow) return navigate(`/book?request=${id}`);
    setSaved(`Saved ${input.phone}. It is on the list to call back.`);
    reset();
    upload.reset();
    phoneBox.current?.focus();
  }

  return (
    <form onSubmit={submit} noValidate className="@container">
      <div className="grid gap-4 @2xl:grid-cols-[14rem_1fr]">
        <PhoneBox
          ref={phoneBox}
          label="Who called?"
          value={values.phone}
          onChange={(event) => {
            set('phone', event.target.value);
            setSaved('');
          }}
          error={errors.phone}
          hint={caller}
        />
        <Choices
          label="How did they reach us?"
          value={values.source}
          options={REACHED_US}
          onChange={(source) => set('source', source)}
        />
        <div className="@2xl:col-span-2">
          <TextBox
            label="Note, if any"
            value={values.note}
            onChange={(event) => set('note', event.target.value)}
            error={errors.note}
            placeholder="What do they need?"
          />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" busy={save.isPending}>
          Save call
        </Button>
        <Button look="plain" disabled={save.isPending} onClick={() => void submit(null, true)}>
          Save and book now
        </Button>
        {values.source === 'VOICE_NOTE' && (
          <label className="text-leaf hover:bg-leaf-light flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 font-medium">
            <Paperclip className="size-4" aria-hidden />
            {upload.isPending
              ? 'Adding...'
              : values.audioFileId
                ? 'Voice note added'
                : 'Add the voice note'}
            <input
              type="file"
              accept="audio/*,.ogg,.opus,.m4a,.mp3,.wav"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = '';
              }}
            />
          </label>
        )}
        <span role="status" className="text-leaf font-medium">
          {saved}
        </span>
      </div>
      <div className="mt-3 empty:hidden">
        <ErrorNote error={upload.error ?? save.error} />
      </div>
    </form>
  );
}

/** Says who a number belongs to as soon as all ten digits are typed. */
function useCaller(typed: string) {
  const phone = phoneCheck.safeParse(typed);
  const farmers = useQuery({
    queryKey: ['farmers', 'by-phone', phone.data],
    queryFn: () => api.get<Farmer[]>(`/farmers/by-phone/${phone.data}`),
    enabled: phone.success,
  });
  if (!phone.success || !farmers.data) return 'Only the number is needed';
  if (!farmers.data.length) return 'New number';
  return farmers.data.map((farmer) => `${farmer.name}, ${farmer.village}`).join(' or ');
}
