import type { FormEvent } from 'react';
import { reasonInput } from '@shared/schemas.ts';
import { useForm, useSave } from '../lib/hooks.ts';
import { Dialog, TextBox } from './form.tsx';
import { Button, ErrorNote } from './ui.tsx';

/** Asks why before anything is closed or cancelled. */
export function ReasonDialog(props: {
  title: string;
  note: string;
  examples: string[];
  action: string;
  save: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { values, set, errors, check } = useForm({ reason: '' });
  const save = useSave(props.save, props.onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(reasonInput);
    if (input) save.mutate(input.reason);
  };
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-soft">{props.note}</p>
        <div className="flex flex-wrap gap-2">
          {props.examples.map((example) => (
            <Button key={example} look="plain" onClick={() => set('reason', example)}>
              {example}
            </Button>
          ))}
        </div>
        <TextBox
          label="Reason"
          value={values.reason}
          onChange={(event) => set('reason', event.target.value)}
          error={errors.reason}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" look="danger" busy={save.isPending}>
          {props.action}
        </Button>
      </form>
    </Dialog>
  );
}
