import { ROLES } from '@shared/labels.ts';
import { Brand, logOut } from '../components/Shell.tsx';
import { Button, Empty, PageHeader } from '../components/ui.tsx';
import type { User } from '../lib/types.ts';

/** What operators and mechanics see until the job sheet is built in slice 3. */
export function StaffHomePage({ user }: { user: User }) {
  return (
    <>
      <header className="border-line flex items-center justify-between border-b px-4 py-2">
        <Brand />
        <Button look="plain" onClick={logOut}>
          Log out
        </Button>
      </header>
      <main className="mx-auto max-w-lg px-4 py-6">
        <PageHeader title={`Namaste, ${user.name}`} note={ROLES[user.role]} />
        <Empty title="Your work list is not ready yet.">
          Please ask the office for today&apos;s work.
        </Empty>
      </main>
    </>
  );
}
