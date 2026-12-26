import { useState } from 'react';
import { ROLES } from '@shared/labels.ts';
import { Brand, logOut } from '../components/Shell.tsx';
import { Button, Loaded, PageHeader } from '../components/ui.tsx';
import {
  BrokenList,
  PartsList,
  ReportDialog,
  ServiceList,
  useMachines,
} from '../components/Upkeep.tsx';
import type { User } from '../lib/types.ts';

/** The mechanic's whole app on one page: what is broken, what needs a service, what to buy. */
export function MechanicApp({ user }: { user: User }) {
  const machines = useMachines();
  const [reporting, setReporting] = useState(false);
  return (
    <>
      <header className="border-line flex items-center justify-between border-b px-4 py-2">
        <Brand />
        <Button look="plain" onClick={logOut}>
          Log out
        </Button>
      </header>
      <main className="mx-auto max-w-2xl px-4 pt-5 pb-16">
        <PageHeader title="Workshop" note={`${user.name}, ${ROLES[user.role].toLowerCase()}`}>
          <Button look="plain" onClick={() => setReporting(true)}>
            Machine broke down
          </Button>
        </PageHeader>
        <Loaded query={machines}>
          {(all) => (
            <div className="space-y-10">
              <section>
                <h2 className="mb-2">Broken now</h2>
                <BrokenList machines={all} />
              </section>
              <section>
                <h2 className="mb-2">Service</h2>
                <ServiceList machines={all} />
              </section>
              <section>
                <h2 className="mb-2">Spare parts</h2>
                <PartsList />
              </section>
              {reporting && <ReportDialog machines={all} onClose={() => setReporting(false)} />}
            </div>
          )}
        </Loaded>
      </main>
    </>
  );
}
