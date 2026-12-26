import { ROLES } from '@shared/labels.ts';
import { Brand, useLogOut } from '../components/Shell.tsx';
import { Button, Empty, PageHeader } from '../components/ui.tsx';
import type { User } from '../lib/types.ts';

/** What operators and mechanics see until the planning slice gives them jobs. */
export function StaffHomePage({ user }: { user: User }) {
  const logOut = useLogOut();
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
        <Empty
          title={
            user.role === 'OPERATOR' ? 'No jobs for you yet.' : 'No machines need you right now.'
          }
        >
          The office will add them here.
        </Empty>
      </main>
    </>
  );
}
