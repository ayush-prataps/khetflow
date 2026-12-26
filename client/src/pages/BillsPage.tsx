import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { acres, count, day, dayAndTime, hours, phoneNumber, rupees } from '@shared/format.ts';
import { ANSWERS, PAY_METHODS } from '@shared/labels.ts';
import { promiseInput } from '@shared/schemas.ts';
import { Dialog, TextBox } from '../components/form.tsx';
import { PaymentDialog, type Payment } from '../components/Payment.tsx';
import { ReasonDialog } from '../components/ReasonDialog.tsx';
import { Tabs } from '../components/Tabs.tsx';
import {
  BackLink,
  Button,
  ButtonLink,
  Empty,
  ErrorNote,
  Loaded,
  PageHeader,
  Pager,
  Tag,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import type { Bill, BillList, HeldJob } from '../lib/types.ts';

type Show = 'UNPAID' | 'ALL';
type BillRow = BillList['rows'][number];

/** Finished jobs the farmer has not agreed to, then who still has to pay. */
export function BillsPage() {
  const [show, setShow] = useState<Show>('UNPAID');
  const [page, setPage] = useState(1);
  const held = useQuery({
    queryKey: ['held'],
    queryFn: () => api.get<HeldJob[]>('/jobs/held'),
    refetchInterval: 30_000,
  });
  const bills = useQuery({
    queryKey: ['bills', show, page],
    queryFn: () => api.get<BillList>(`/bills?show=${show}&page=${page}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHeader
        title="Bills"
        note={
          bills.data &&
          (bills.data.unpaid
            ? `${rupees(bills.data.owed_paise)} still to come, on ${count(bills.data.unpaid, 'bill')}`
            : 'Everything is paid')
        }
      />
      {!!held.data?.length && (
        <section className="mb-8">
          <h2>To settle</h2>
          <ul className="border-line divide-line mt-2 divide-y border-y">
            {held.data.map((job) => (
              <HeldRow key={job.id} job={job} />
            ))}
          </ul>
        </section>
      )}
      <Tabs
        label="Show"
        tabs={[
          { id: 'UNPAID', name: 'Still to pay' },
          { id: 'ALL', name: 'All bills' },
        ]}
        value={show}
        onChange={(id: Show) => {
          setShow(id);
          setPage(1);
        }}
      />
      <Loaded query={bills}>
        {({ rows, total, pageSize }) =>
          rows.length ? (
            <>
              <ul className="border-line divide-line divide-y border-b">
                {rows.map((bill) => (
                  <li key={bill.id}>
                    <Link
                      to={`/bills/${bill.id}`}
                      className="hover:bg-shade -mx-2 grid grid-cols-[1fr_auto] gap-x-4 rounded-lg px-2 py-3"
                    >
                      <span className="font-medium">{bill.farmer}</span>
                      <span className="text-right font-semibold tabular-nums">
                        {rupees(bill.owed_paise || bill.charged_paise)}
                      </span>
                      <span className="text-soft">
                        {bill.village}. {bill.owed_paise ? reminderNote(bill) : bill.season}
                      </span>
                      <span className="text-soft text-right">
                        {!bill.owed_paise ? (
                          <Tag tone="good">Paid</Tag>
                        ) : bill.owed_paise < bill.charged_paise ? (
                          `left of ${rupees(bill.charged_paise)}`
                        ) : (
                          'nothing paid yet'
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager {...{ page, pageSize, total, onPage: setPage }} />
            </>
          ) : show === 'UNPAID' ? (
            <Empty title="Nobody owes anything." />
          ) : (
            <Empty title="No bills yet.">
              A bill appears when a farmer signs for a job or brings a tool back.
            </Empty>
          )
        }
      </Loaded>
    </>
  );
}

/** What happens next with an unpaid bill, in one sentence. */
function reminderNote(bill: Pick<BillRow, 'promised_on' | 'reminded_at' | 'remind_on'>) {
  if (bill.promised_on && bill.promised_on >= dayFromToday())
    return `Will pay on ${day(bill.promised_on)}`;
  const next =
    bill.remind_on! <= dayFromToday()
      ? 'Reminder goes out today'
      : `Reminder on ${day(bill.remind_on!)}`;
  return bill.reminded_at ? `Reminded on ${day(bill.reminded_at)}. ${next}` : next;
}

const HeldRow = ({ job }: { job: HeldJob }) => (
  <li className="grid grid-cols-[1fr_auto] items-center gap-4 py-3">
    <div>
      <p className="font-medium">
        {job.farmer}, {job.village}
      </p>
      <p>
        {ANSWERS[job.answer]}
        {job.note && `: "${job.note}"`}
      </p>
      <p className="text-soft">
        {job.rental}, finished {dayAndTime(job.finished_at!)}. Shown{' '}
        {rupees(job.shown_amount_paise)}
      </p>
    </div>
    <ButtonLink to={`/jobs/${job.id}`}>Settle</ButtonLink>
  </li>
);

/** One farmer's bill for one season: every job and tool, what was paid and what is left. */
export function BillPage() {
  const { id } = useParams();
  const bill = useQuery({
    queryKey: ['bill', id],
    queryFn: () => api.get<Bill>(`/bills/${id}`),
    refetchInterval: 30_000,
  });
  return (
    <>
      <span className="print:hidden">
        <BackLink to="/bills">Bills</BackLink>
      </span>
      <Loaded query={bill}>{(shown) => <OneBill bill={shown} />}</Loaded>
    </>
  );
}

function OneBill({ bill }: { bill: Bill }) {
  const [open, setOpen] = useState<'pay' | 'promise' | null>(null);
  const [wrong, setWrong] = useState<Bill['payments'][number] | null>(null);
  const close = () => setOpen(null);
  const pay = useSave(
    (payment: Payment) => api.post(`/farmers/${bill.farmer_id}/payments`, payment),
    close,
  );
  const remind = useSave(() => api.post(`/bills/${bill.id}/remind`));
  const before = bill.others.filter((one) => one.owed_paise > 0);
  const owed = bill.owed_paise + before.reduce((sum, one) => sum + one.owed_paise, 0);
  const paid = bill.charged_paise - bill.owed_paise;
  return (
    <>
      <p className="mb-4 hidden text-lg font-semibold print:block">Dharti Agri Rentals</p>
      <PageHeader
        title={`Bill ${bill.id} for ${bill.farmer}`}
        note={`${bill.village}, ${phoneNumber(bill.phone)}. ${bill.season}`}
      >
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button look="plain" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden /> Print
          </Button>
          <ButtonLink to={`/farmers/${bill.farmer_id}`} look="plain">
            Open farmer
          </ButtonLink>
          {owed > 0 && <Button onClick={() => setOpen('pay')}>Take payment</Button>}
        </div>
      </PageHeader>
      <ul className="border-line divide-line divide-y border-y">
        {bill.lines.map((line) => (
          <BillLine key={line.id} line={line} />
        ))}
      </ul>
      <dl className="mt-3 ml-auto max-w-sm space-y-1">
        <Sum name="Total" paise={bill.charged_paise} />
        <Sum name="Paid" paise={paid} />
        <Sum name={bill.owed_paise ? 'Left to pay' : 'Fully paid'} paise={bill.owed_paise} big />
        {before.map((one) => (
          <Sum
            key={one.id}
            name={
              <Link to={`/bills/${one.id}`} className="text-leaf font-medium">
                Also left on bill {one.id}, {one.season}
              </Link>
            }
            paise={one.owed_paise}
          />
        ))}
      </dl>
      <p className="text-soft mt-2 text-right">No GST is charged on hiring farm machines.</p>
      {bill.owed_paise > 0 && (
        <section className="bg-shade mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 print:hidden">
          <p className="min-w-56 flex-1">
            {reminderNote(bill)}. Reminders go out by themselves each week until this is paid.
          </p>
          <span className="flex flex-wrap gap-2">
            <Button look="plain" onClick={() => setOpen('promise')}>
              Will pay later
            </Button>
            <Button look="plain" busy={remind.isPending} onClick={() => remind.mutate(undefined)}>
              Remind now
            </Button>
          </span>
          {remind.error && (
            <div className="basis-full">
              <ErrorNote error={remind.error} />
            </div>
          )}
        </section>
      )}
      {bill.payments.length > 0 && (
        <section
          className={`mt-8 ${bill.payments.every((one) => one.undone_at) ? 'print:hidden' : ''}`}
        >
          <h2>Payments from {bill.farmer}</h2>
          {bill.others.length > 0 && (
            <p className="text-soft">On all bills together. The oldest bill is paid first.</p>
          )}
          <ul className="border-line divide-line mt-2 divide-y border-y">
            {bill.payments.map((one) => (
              <PaymentRow key={one.id} payment={one} onUndo={() => setWrong(one)} />
            ))}
          </ul>
        </section>
      )}
      {open === 'pay' && (
        <PaymentDialog
          farmer={bill.farmer}
          owedPaise={owed}
          busy={pay.isPending}
          error={pay.error}
          onSave={(payment, onError) => pay.mutate(payment, { onError })}
          onClose={close}
        />
      )}
      {open === 'promise' && <PromiseDialog bill={bill} onClose={close} />}
      {wrong && (
        <ReasonDialog
          title={`Undo ${rupees(wrong.amount_paise)}, ${PAY_METHODS[wrong.method]}?`}
          note={`Only for a payment that was typed wrong. It stays on the list, crossed out, and ${bill.farmer} gets a message. Then take the payment again with the right amount.`}
          examples={['Wrong amount', 'Wrong farmer', 'Typed twice']}
          action="Undo payment"
          save={(reason) => api.post(`/payments/${wrong.id}/undo`, { reason })}
          onClose={() => setWrong(null)}
        />
      )}
    </>
  );
}

/** A payment that was undone stays in sight for the office, but not on the printed bill. */
const PaymentRow = (props: { payment: Bill['payments'][number]; onUndo: () => void }) => {
  const { undone_at, ...one } = props.payment;
  return (
    <li
      className={`flex items-center justify-between gap-4 py-2 ${undone_at ? 'print:hidden' : ''}`}
    >
      <div>
        <p className={undone_at ? 'text-soft line-through' : ''}>
          <span className="font-medium">{PAY_METHODS[one.method]}</span>
          <span className="text-soft">
            , {dayAndTime(one.received_at)}, taken by {one.taken_by}
            {one.upi_ref && `, number ${one.upi_ref}`}
          </span>
        </p>
        {undone_at && (
          <p>
            Undone by {one.undone_by}, {dayAndTime(undone_at)}: {one.undone_because}
          </p>
        )}
      </div>
      <span className="flex items-center gap-1">
        {!undone_at && (
          <Button look="quiet" className="print:hidden" onClick={props.onUndo}>
            Undo
          </Button>
        )}
        <span
          className={`min-w-20 text-right tabular-nums ${undone_at ? 'text-soft line-through' : 'font-semibold'}`}
        >
          {rupees(one.amount_paise)}
        </span>
      </span>
    </li>
  );
};

const Sum = (props: { name: ReactNode; paise: number; big?: boolean }) => (
  <div className={`flex justify-between gap-6 ${props.big ? 'text-xl font-semibold' : ''}`}>
    <dt>{props.name}</dt>
    <dd className="tabular-nums">{rupees(props.paise)}</dd>
  </div>
);

/** After the mandi sale is a normal answer. The reminder waits for that day. */
function PromiseDialog({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const { values, set, errors, setErrors, check } = useForm({
    promisedOn: bill.promised_on ?? dayFromToday(15),
  });
  const save = useSave((input: object) => api.put(`/bills/${bill.id}/promise`, input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(promiseInput);
    if (input) save.mutate(input, { onError: (error) => setErrors(error.fields) });
  };
  return (
    <Dialog title={`When will ${bill.farmer} pay?`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextBox
          type="date"
          label="Day"
          min={dayFromToday()}
          value={values.promisedOn}
          onChange={(event) => set('promisedOn', event.target.value)}
          error={errors.promisedOn}
          hint="For example after the crop is sold. No reminder goes out before this day."
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save the day
        </Button>
      </form>
    </Dialog>
  );
}

type Line = Bill['lines'][number];

const BillLine = ({ line }: { line: Line }) => (
  <li className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
    {line.kind === 'JOB' ? <JobFacts line={line} /> : <ToolFacts line={line} />}
    <div className="text-right tabular-nums">
      <p className="font-semibold">{rupees(line.amount_paise)}</p>
      <p className="text-soft">{howMany(line)}</p>
    </div>
  </li>
);

/** "2.5 hours × ₹1,200", the sum behind the amount. */
function howMany({ unit, quantity, rate_paise }: Line) {
  if (unit === 'ONCE') return '';
  const size =
    unit === 'HOUR' ? hours(quantity) : unit === 'ACRE' ? acres(quantity) : count(quantity, 'day');
  return `${size} × ${rupees(rate_paise)}`;
}

const JobFacts = ({ line }: { line: Line }) => (
  <div>
    <p className="font-medium">
      {line.rental}, {line.field}
    </p>
    <p className="text-soft">
      {day(line.finished_at!)}. Engine ran {hours(line.engine_hours!)}, {acres(line.area_acres!)}
    </p>
    {!!line.stuck_hours && (
      <p>
        Stuck for {hours(line.stuck_hours)}
        {line.unit === 'HOUR' ? ', not charged' : ''}
      </p>
    )}
    <Link
      to={`/jobs/${line.job_id}`}
      className="text-leaf inline-flex min-h-8 items-center font-medium print:hidden"
    >
      Photo and signature
    </Link>
  </div>
);

const TOOL_LINES = {
  TOOL_RENT: '',
  TOOL_LATE: ', late',
  TOOL_DAMAGE: ', damage above the deposit',
};

const ToolFacts = ({ line }: { line: Line }) => (
  <div>
    <p className="font-medium">
      {line.rental} {line.tag}
      {TOOL_LINES[line.kind as keyof typeof TOOL_LINES]}
    </p>
    {line.kind === 'TOOL_RENT' && (
      <>
        <p className="text-soft">
          {day(line.out_at!)} to {day(line.returned_at!)}, due {day(line.due_on!)}
        </p>
        <p className="text-soft">
          Deposit: {rupees(line.refund_paise ?? 0)} given back
          {!!line.deposit_used_paise && `, ${rupees(line.deposit_used_paise)} kept for damage`}
        </p>
        {line.damage_note && (
          <p>
            {line.damage_note}, {rupees(line.damage_paise ?? 0)}.{' '}
            {line.damage_photo_id && (
              <a
                href={`/api/files/${line.damage_photo_id}`}
                target="_blank"
                rel="noreferrer"
                className="text-leaf font-medium"
              >
                Photo
              </a>
            )}
          </p>
        )}
      </>
    )}
  </div>
);
