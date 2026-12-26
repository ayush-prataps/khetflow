import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { loginInput } from '@shared/schemas.ts';
import { PhoneBox, TextBox } from '../components/form.tsx';
import { Brand } from '../components/Shell.tsx';
import { Button, ErrorNote } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';

export function LoginPage() {
  const queries = useQueryClient();
  const [visible, setVisible] = useState(false);
  const { values, set, errors, check } = useForm({ phone: '', password: '' });
  const logIn = useSave(
    (input: object) => api.post('/login', input),
    () => void queries.invalidateQueries({ queryKey: ['me'] }),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(loginInput);
    if (input) logIn.mutate(input);
  };
  return (
    <main className="bg-shade grid min-h-screen place-items-center p-4">
      <form
        onSubmit={submit}
        noValidate
        className="w-full max-w-sm space-y-5 rounded-xl bg-white p-6 shadow-sm sm:p-8"
      >
        <Brand />
        <h1>Log in to Dharti Agri Rentals</h1>
        <PhoneBox
          label="Your phone number"
          autoComplete="username"
          autoFocus
          value={values.phone}
          onChange={(event) => set('phone', event.target.value)}
          error={errors.phone}
        />
        <div>
          <TextBox
            label="Password"
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={values.password}
            onChange={(event) => set('password', event.target.value)}
            error={errors.password}
          />
          <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="accent-leaf size-5"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
            />
            Show password
          </label>
        </div>
        <ErrorNote error={logIn.error} />
        <Button type="submit" busy={logIn.isPending} className="w-full">
          Log in
        </Button>
        <p className="text-center">
          <Link to="/queue" className="text-leaf font-medium">
            See the booking order
          </Link>
        </p>
      </form>
    </main>
  );
}
