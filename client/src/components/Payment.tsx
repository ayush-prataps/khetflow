import { useState, type FormEvent } from 'react';
import { rupees } from '@shared/format.ts';
import { PAY_METHODS, type PayMethod } from '@shared/labels.ts';
import { paymentInput } from '@shared/schemas.ts';
import type { ApiError } from '../lib/api.ts';
import { useForm } from '../lib/hooks.ts';
import { newKey } from '../lib/outbox.ts';
import { Choices, Dialog, TextBox } from './form.tsx';
import { BIG, Button, ErrorNote } from './ui.tsx';

export interface Payment {
  /** Made when the box opens, so pressing twice or a weak network saves it once. */
  entryId: string;
  rupees: number;
  method: PayMethod;
  upiRef: string | null;
}

/** Money from a farmer, the same box at the office and in the field. */
export function PaymentDialog(props: {
  farmer: string;
  owedPaise: number;
  busy: boolean;
  error: ApiError | null;
  onSave: (payment: Payment, onError: (error: ApiError) => void) => void;
  onClose: () => void;
}) {
  const { farmer, owedPaise } = props;
  const [entryId] = useState(newKey);
  const { values, set, errors, setErrors, check } = useForm({
    rupees: String(owedPaise / 100),
    method: null as PayMethod | null,
    upiRef: '',
  });
  const left = owedPaise - Math.round(Number(values.rupees) * 100);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(paymentInput, { ...values, entryId });
    if (!input) return;
    if (left < 0) setErrors({ rupees: `${farmer} owes only ${rupees(owedPaise)}` });
    else props.onSave(input, (error) => setErrors(error.fields));
  };
  return (
    <Dialog title={`Money from ${farmer}`} onClose={props.onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          label="Amount in rupees"
          inputMode="decimal"
          autoComplete="off"
          value={values.rupees}
          onChange={(event) => set('rupees', event.target.value)}
          error={errors.rupees}
          hint={
            left > 0
              ? `${rupees(left)} will still be left`
              : left === 0
                ? `This is everything ${farmer} owes. Change it if they pay a part`
                : undefined
          }
        />
        <Choices
          label="How?"
          value={values.method}
          options={PAY_METHODS}
          onChange={(method) => set('method', method)}
          error={errors.method}
        />
        {values.method === 'UPI' && (
          <TextBox
            label="UPI number, 12 digits"
            inputMode="numeric"
            autoComplete="off"
            maxLength={16}
            value={values.upiRef}
            onChange={(event) => set('upiRef', event.target.value)}
            error={errors.upiRef}
            hint="Read it from the farmer's phone after they paid. This app does not move money."
          />
        )}
        <p className="text-soft">{farmer} gets a message with the amount and what is left.</p>
        <ErrorNote error={props.error} />
        <Button type="submit" className={BIG} busy={props.busy}>
          Save payment
        </Button>
      </form>
    </Dialog>
  );
}
