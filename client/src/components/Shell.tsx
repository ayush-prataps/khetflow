import { useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  ChartColumn,
  Ellipsis,
  Fuel,
  House,
  IdCard,
  LogOut,
  MessageSquareText,
  PhoneIncoming,
  ReceiptIndianRupee,
  SprayCan,
  Tractor,
  Users,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { ROLES } from '@shared/labels.ts';
import { api } from '../lib/api.ts';
import { useToday } from '../lib/hooks.ts';
import type { User } from '../lib/types.ts';
import { Dialog } from './form.tsx';
import { ButtonLink } from './ui.tsx';

const LINKS = [
  { to: '/', label: 'Today', icon: House },
  { to: '/requests', label: 'Calls', icon: PhoneIncoming },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/tools', label: 'Tools', icon: SprayCan },
  { to: '/machines', label: 'Machines', icon: Tractor },
  { to: '/bills', label: 'Bills', icon: ReceiptIndianRupee },
  { to: '/farmers', label: 'Farmers', icon: Users },
  { to: '/diesel', label: 'Diesel', icon: Fuel },
  { to: '/messages', label: 'Messages', icon: MessageSquareText },
];
const ON_PHONE = LINKS.slice(0, 4);
const UNDER_MORE = LINKS.slice(4);
const FOR_OWNER = [
  { to: '/business', label: 'Business', icon: ChartColumn },
  { to: '/staff', label: 'Staff', icon: IdCard },
];

/** Loads the page fresh, so nothing of this person's stays in the browser for the next one. */
export const logOut = () => void api.post('/logout').finally(() => window.location.assign('/'));

export const Brand = () => (
  <span className="flex items-center gap-2 text-xl font-semibold">
    <img src="/icon.svg" alt="" className="size-8" />
    KhetFlow
  </span>
);

/** The office layout: a side menu on a laptop, a bottom bar on a phone. */
export function Shell({ user }: { user: User }) {
  const [more, setMore] = useState(false);
  const today = useToday().data;
  const extra = user.role === 'OWNER' ? FOR_OWNER : [];
  const toDo: Record<string, number | undefined> = {
    '/requests': today?.requests.open,
    '/tools': today?.tools.late,
    '/machines': today?.broken.length,
    '/bills': today?.held,
  };

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[15rem_minmax(0,1fr)] print:block">
      <aside className="bg-shade border-line sticky top-0 hidden h-screen flex-col border-r p-4 lg:flex print:hidden">
        <Brand />
        <ButtonLink to="/book" className="mt-6">
          <CalendarPlus className="size-5" aria-hidden /> New booking
        </ButtonLink>
        <nav aria-label="Main" className="mt-6 space-y-1">
          {[...LINKS, ...extra].map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex min-h-10 items-center gap-3 rounded-lg px-3 ${isActive ? 'bg-leaf-light text-leaf-dark font-medium' : 'hover:bg-white'}`
              }
            >
              <Icon className="size-5" aria-hidden /> {label}
              {!!toDo[to] && (
                <span className="bg-mustard-light text-mustard ml-auto rounded px-2 text-sm font-medium">
                  {toDo[to]}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-line mt-auto flex items-center justify-between border-t pt-4">
          <div className="leading-tight">
            <p className="font-medium">{user.name}</p>
            <p className="text-soft text-sm">{ROLES[user.role]}</p>
          </div>
          <button
            type="button"
            onClick={logOut}
            title="Log out"
            aria-label="Log out"
            className="text-soft hover:text-ink p-2"
          >
            <LogOut className="size-5" aria-hidden />
          </button>
        </div>
      </aside>

      <header className="border-line flex items-center justify-between border-b px-4 py-2 lg:hidden print:hidden">
        <Brand />
        <ButtonLink to="/book">
          <CalendarPlus className="size-5" aria-hidden /> Book
        </ButtonLink>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-28 sm:px-8 lg:py-8">
        <Outlet />
      </main>

      <nav
        aria-label="Main"
        className="border-line fixed inset-x-0 bottom-0 grid grid-cols-5 border-t bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      >
        {ON_PHONE.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `relative flex min-h-14 flex-col items-center justify-center text-sm ${isActive ? 'text-leaf font-medium' : 'text-soft'}`
            }
          >
            <Icon className="size-5" aria-hidden /> {label}
            {!!toDo[to] && (
              <span className="bg-mustard-light text-mustard absolute top-1 left-1/2 ml-2 rounded px-1 text-xs font-semibold">
                {toDo[to]}
              </span>
            )}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMore(true)}
          className="text-soft flex min-h-14 flex-col items-center justify-center text-sm"
        >
          <Ellipsis className="size-5" aria-hidden /> More
        </button>
      </nav>
      {more && (
        <Dialog title={`${user.name}, ${ROLES[user.role]}`} onClose={() => setMore(false)}>
          <div className="space-y-1">
            {[...UNDER_MORE, ...extra].map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMore(false)}
                className="hover:bg-shade flex min-h-12 items-center gap-3 rounded-lg px-3"
              >
                <Icon className="size-5" aria-hidden /> {label}
              </NavLink>
            ))}
            <button
              type="button"
              onClick={logOut}
              className="hover:bg-shade flex min-h-12 w-full items-center gap-3 rounded-lg px-3"
            >
              <LogOut className="size-5" aria-hidden /> Log out
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
