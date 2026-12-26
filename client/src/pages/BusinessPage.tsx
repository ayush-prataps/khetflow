import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Copy, FileSpreadsheet, Printer, Share2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { count, day, dayRange, hours, rupees } from '@shared/format.ts';
import { PERIODS, type Period } from '@shared/labels.ts';
import {
  asText,
  costOf,
  farmersIn,
  idle,
  type MachineNumbers,
  type Numbers,
} from '@shared/numbers.ts';
import { Dialog } from '../components/form.tsx';
import { LoansAndSubsidy, OperatorPay } from '../components/MoneyOut.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { Button, Empty, Facts, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';

type Shown = 'numbers' | 'pay' | 'loans';
const TABS: { id: Shown; name: string }[] = [
  { id: 'numbers', name: 'Numbers' },
  { id: 'pay', name: 'Operator pay' },
  { id: 'loans', name: 'Loans and subsidy' },
];

/** The owner's one place: what came in, what went out and what is still to come. */
export function BusinessPage() {
  const [address, setAddress] = useSearchParams();
  const tab = TABS.find((one) => one.id === address.get('show'))?.id ?? 'numbers';
  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Business" note="Only you see this page" />
        <Tabs
          label="Show"
          tabs={TABS}
          value={tab}
          onChange={(id) => setAddress({ show: id }, { replace: true })}
        />
      </div>
      <div className="pt-4">
        {tab === 'numbers' && <NumbersTab />}
        {tab === 'pay' && <OperatorPay />}
        {tab === 'loans' && <LoansAndSubsidy />}
      </div>
    </>
  );
}

function NumbersTab() {
  const [period, setPeriod] = useState<Period>('SEASON');
  const [sharing, setSharing] = useState(false);
  const numbers = useQuery({
    queryKey: ['numbers', period],
    queryFn: () => api.get<Numbers>(`/business/numbers?period=${period}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div role="group" aria-label="Time" className="bg-shade flex rounded-lg p-1">
          {(Object.entries(PERIODS) as [Period, string][]).map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === period}
              onClick={() => setPeriod(id)}
              className="aria-pressed:text-leaf-dark text-soft min-h-10 rounded-md px-3 aria-pressed:bg-white aria-pressed:font-medium aria-pressed:shadow-sm sm:px-4"
            >
              {name}
            </button>
          ))}
        </div>
        <Button look="plain" disabled={!numbers.data} onClick={() => setSharing(true)}>
          <Share2 className="size-4" aria-hidden /> Share
        </Button>
      </div>
      <Loaded query={numbers} rows={8}>
        {(shown) => (
          <div className="space-y-10">
            <Summary numbers={shown} />
            <Machines numbers={shown} />
            <WhoOwes numbers={shown} />
            {sharing && <ShareDialog numbers={shown} onClose={() => setSharing(false)} />}
          </div>
        )}
      </Loaded>
    </>
  );
}

/** One sum that can be followed: earned, less running cost, is what is left over. */
function Summary({ numbers }: { numbers: Numbers }) {
  const { cashPaise, upiPaise } = numbers.received;
  return (
    <section>
      <p className="mb-4 hidden font-medium print:block">Dharti Agri Rentals</p>
      <h2 className="text-soft font-normal">
        {PERIODS[numbers.period]}, {dayRange(numbers.from, numbers.to)}
      </h2>
      <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-3">
        <Figure name="Earned" paise={numbers.incomePaise} />
        <span className="text-soft hidden pb-1 text-2xl sm:block">−</span>
        <Figure name="Running cost" paise={numbers.costPaise} />
        <span className="text-soft hidden pb-1 text-2xl sm:block">=</span>
        <Figure name="Left over" paise={numbers.leftPaise} strong />
      </div>
      <Answers numbers={numbers} />
      <p className="text-soft mt-4 max-w-3xl">
        Received in this time: {rupees(cashPaise)} in cash and {rupees(upiPaise)} by UPI.
        {numbers.notConfirmed > 0 &&
          ` ${count(numbers.notConfirmed, 'finished job is', 'finished jobs are')} not confirmed by the farmer, so not counted as earned yet.`}
      </p>
    </section>
  );
}

/** The owner's three questions, answered before any table. */
function Answers({ numbers }: { numbers: Numbers }) {
  const best = numbers.machines.filter((machine) => machine.leftPaise > 0).slice(0, 3);
  const still = idle(numbers);
  const [most] = numbers.villages;
  return (
    <div className="border-line mt-5 border-y py-4">
      <Facts
        rows={[
          [
            'Made the most',
            best.length
              ? best.map((one) => `${one.code} ${rupees(one.leftPaise)}`).join(', ')
              : 'No machine has earned yet',
          ],
          ['Sat idle', still.length ? still.map((one) => one.code).join(', ') : 'None'],
          [
            'Still owe us',
            most
              ? `${rupees(numbers.owedPaise)} in all, most of it in ${most.village} (${rupees(most.owedPaise)})`
              : 'Nobody',
          ],
        ]}
      />
    </div>
  );
}

const Figure = (props: { name: string; paise: number; strong?: boolean }) => (
  <div className="min-w-32">
    <p className="text-soft">{props.name}</p>
    <p
      className={`text-3xl font-semibold tabular-nums ${props.paise < 0 ? 'text-brick' : props.strong ? 'text-leaf' : ''}`}
    >
      {rupees(props.paise)}
    </p>
  </div>
);

/** Which machines made money, and which sat idle. The best one is on top. */
function Machines({ numbers }: { numbers: Numbers }) {
  return (
    <section>
      <h2>Machines</h2>
      <p className="text-soft">
        A tractor and what it pulls share the money equally. Running cost is diesel, operator pay,
        service and repairs. Loan EMIs are beside it, because they are due even when a machine
        stands still.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full">
          <thead className="text-soft text-left text-sm">
            <tr>
              <Head left>Machine</Head>
              <Head wide>Earned</Head>
              <Head wide>Running cost</Head>
              <Head>Left over</Head>
              <Head left>Worked</Head>
              <Head wide>EMI a month</Head>
            </tr>
          </thead>
          <tbody>
            {numbers.machines.map((machine) => (
              <MachineRow key={machine.id} machine={machine} days={numbers.days} />
            ))}
            {numbers.tools.map((tool) => (
              <tr key={tool.name} className="border-line border-t">
                <td className="py-2 pr-4 font-medium">{tool.name}, rent</td>
                <Money wide paise={tool.incomePaise} />
                <td className={WIDE} />
                <Money strong paise={tool.incomePaise} />
                <td colSpan={2} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** On a phone these stand under the machine's name, so "Left over" is always in sight. */
const WIDE = 'hidden sm:table-cell print:table-cell';
const Head = (props: { left?: boolean; wide?: boolean; children: ReactNode }) => (
  <th
    className={`py-2 pr-4 font-normal whitespace-nowrap ${props.left ? '' : 'text-right'} ${props.wide ? WIDE : ''}`}
  >
    {props.children}
  </th>
);
const Money = ({ paise, strong, wide }: { paise: number; strong?: boolean; wide?: boolean }) => (
  <td
    className={`py-2 pr-4 text-right whitespace-nowrap tabular-nums ${paise < 0 ? 'text-brick' : ''} ${strong ? 'font-semibold' : ''} ${wide ? WIDE : ''}`}
  >
    {paise ? rupees(paise) : '–'}
  </td>
);

function MachineRow({ machine, days }: { machine: MachineNumbers; days: number }) {
  const { dieselPaise, payPaise, upkeepPaise } = machine;
  const parts = [
    dieselPaise && `diesel ${rupees(dieselPaise)}`,
    payPaise && `operator ${rupees(payPaise)}`,
    upkeepPaise && `service and repairs ${rupees(upkeepPaise)}`,
  ].filter(Boolean);
  return (
    <tr className="border-line border-t align-top">
      <td className="py-2 pr-4">
        <span className="font-medium">{machine.code}</span>{' '}
        <span className="text-soft">{machine.name}</span>
        <span className="text-soft block text-sm sm:hidden print:hidden">
          Earned {rupees(machine.incomePaise)}, cost {rupees(costOf(machine))}
          {machine.emiPaise && `, EMI ${rupees(machine.emiPaise)} a month`}
        </span>
      </td>
      <Money wide paise={machine.incomePaise} />
      <td className={`py-2 pr-4 text-right tabular-nums ${WIDE}`}>
        {costOf(machine) ? rupees(costOf(machine)) : '–'}
        {parts.length > 0 && (
          <span className="text-soft block min-w-44 text-sm">{parts.join(', ')}</span>
        )}
      </td>
      <Money paise={machine.leftPaise} strong />
      <td className="min-w-24 py-2 sm:min-w-44 sm:pr-4">
        {machine.daysWorked ? (
          <>
            <span className="bg-shade mt-2 mb-1 block h-2 rounded-full" aria-hidden>
              <span
                className="bg-leaf block h-2 rounded-full"
                style={{ width: `${(machine.daysWorked / days) * 100}%` }}
              />
            </span>
            <span className="text-soft text-sm">
              {machine.daysWorked} of {count(days, 'day')}, {hours(machine.hours)}
            </span>
          </>
        ) : (
          <Tag tone="wait">Sat idle</Tag>
        )}
      </td>
      <Money wide paise={machine.emiPaise ?? 0} />
    </tr>
  );
}

function WhoOwes({ numbers }: { numbers: Numbers }) {
  return (
    <section>
      <h2>Who still owes us</h2>
      {numbers.villages.length ? (
        <>
          <p className="text-soft">
            {rupees(numbers.owedPaise)} today, from {count(farmersIn(numbers.villages), 'farmer')},
            all seasons. Open a village to see the farmers.
          </p>
          <ul className="border-line divide-line mt-2 divide-y border-y">
            {numbers.villages.map((village) => (
              <li key={village.village}>
                <details className="group">
                  <summary className="hover:bg-shade flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      className="text-soft size-5 -rotate-90 transition-transform group-open:rotate-0"
                      aria-hidden
                    />
                    <span className="font-medium">{village.village}</span>
                    <span className="text-soft">{count(farmersIn([village]), 'farmer')}</span>
                    <span className="ml-auto font-semibold tabular-nums">
                      {rupees(village.owedPaise)}
                    </span>
                  </summary>
                  <ul className="pb-2 pl-8">
                    {village.farmers.map((farmer) => (
                      <li key={farmer.billId}>
                        <Link
                          to={`/bills/${farmer.billId}`}
                          className="hover:bg-shade flex min-h-10 items-center justify-between gap-4 rounded-lg"
                        >
                          <span>
                            {farmer.name}
                            {farmer.promisedOn && (
                              <span className="text-soft">
                                , will pay on {day(farmer.promisedOn)}
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums">{rupees(farmer.owedPaise)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="mt-2">
          <Empty title="Nobody owes anything." />
        </div>
      )}
    </section>
  );
}

/** Three ways out, each from the same numbers. Nothing is sent by the app itself. */
function ShareDialog({ numbers, onClose }: { numbers: Numbers; onClose: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    // The newer way to copy is switched off on plain http, which is how a phone opens this app.
    box.current?.select();
    setCopied(document.execCommand('copy'));
  };
  const print = () => {
    onClose();
    // The box has to be gone before the page is printed.
    setTimeout(() => window.print(), 50);
  };
  return (
    <Dialog title="Share these numbers" onClose={onClose}>
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1 block font-medium">Text for WhatsApp</span>
          <textarea
            ref={box}
            readOnly
            rows={11}
            value={asText(numbers)}
            className="border-line bg-shade w-full rounded-lg border p-3 leading-snug"
          />
        </label>
        <Button onClick={copy}>
          <Copy className="size-4" aria-hidden /> {copied ? 'Copied. Paste it in WhatsApp' : 'Copy'}
        </Button>
        <div className="border-line flex flex-wrap gap-2 border-t pt-4">
          <a
            href={`/api/business/sheet?period=${numbers.period}`}
            download
            className="border-line hover:bg-shade inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 font-medium"
          >
            <FileSpreadsheet className="size-4" aria-hidden /> Spreadsheet
          </a>
          <Button look="plain" className="sm:min-h-11" onClick={print}>
            <Printer className="size-4" aria-hidden /> Print or save as PDF
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
