import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { loginInput } from '@shared/schemas.ts';
import { PasswordBox, PhoneBox } from '../components/form.tsx';
import { Brand } from '../components/Shell.tsx';
import { Button, ErrorNote } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm, useSave } from '../lib/hooks.ts';

export function LoginPage() {
  const { values, set, errors, check } = useForm({ phone: '', password: '' });
  // Loads the page again, so a phone left open since an earlier version gets the new screens.
  const logIn = useSave(
    (input: object) => api.post('/login', input),
    () => window.location.reload(),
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
        <PasswordBox
          label="Password or PIN"
          autoComplete="current-password"
          value={values.password}
          onChange={(event) => set('password', event.target.value)}
          error={errors.password}
          hint="Farmers use their 4-digit PIN"
        />
        <ErrorNote error={logIn.error} />
        <Button type="submit" busy={logIn.isPending} className="w-full">
          Log in
        </Button>
        <p className="text-center">
          <Link to="/free" className="text-leaf font-medium">
            See what is free
          </Link>
        </p>
      </form>
    </main>
  );
}
