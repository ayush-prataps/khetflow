import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Camera, Check } from 'lucide-react';
import { Link } from 'react-router';
import { count, day, phoneNumber, rupees, weekday } from '@shared/format.ts';
import { dayOf } from '@shared/days.ts';
import { CONDITIONS, type Condition } from '@shared/labels.ts';
import { giveToolInput, takeBackInput } from '@shared/schemas.ts';
import { DEPOSIT_PAISE, toolCharge } from '@shared/tool.ts';
import { FarmerPicker } from '../components/FarmerPicker.tsx';
import { Choices, Dialog, SelectBox, TextBox } from '../components/form.tsx';
import { JustBooked } from '../components/JustBooked.tsx';
import { Button, Empty, ErrorNote, Facts, Loaded, PageHeader, Tag } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { dayFromToday, useForm, useSave } from '../lib/hooks.ts';
import { shrinkPhoto } from '../lib/photo.ts';
import type { Farmer, ToolBack, ToolOut, Tools, ToolType, ToolWaiting } from '../lib/types.ts';

const onDay = (value: string) =>
  value === dayFromToday() ? 'today' : `${weekday(value)} ${day(value)}`;

/** Sprayers and pumps: how many are here, who is next, and who has one at home. */
export function ToolsPage() {
  const [open, setOpen] = useState<{ give: ToolWaiting | 'walk-in' } | { back: ToolOut } | null>(
    null,
  );
  const tools = useQuery({
    queryKey: ['tools'],
    queryFn: () => api.get<Tools>('/tools'),
    refetchInterval: 30_000,
  });
  const close = () => setOpen(null);
  return (
    <>
      <PageHeader title="Tools" note="A tool goes to one farmer at a time, with a ₹1,000 deposit.">
        <Button onClick={() => setOpen({ give: 'walk-in' })}>Give a tool</Button>
      </PageHeader>
      <JustBooked />
      <Loaded query={tools} rows={8}>
        {(view) => (
          <div className="space-y-10">
            <ul className="grid gap-4 sm:grid-cols-2">
              {view.types.map((type) => (
                <TypeCard key={type.id} type={type} />
              ))}
            </ul>
            {view.waiting.length > 0 && (
              <section>
                <h2>Waiting to collect</h2>
                <p className="text-soft">Whoever asked first gets one first.</p>
                <ul className="border-line divide-line mt-2 divide-y border-y">
                  {view.waiting.map((one) => (
                    <WaitingRow key={one.id} one={one} onGive={() => setOpen({ give: one })} />
                  ))}
                </ul>
              </section>
            )}
            <section>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                <h2>With farmers</h2>
                <p className="text-soft">
                  Deposits held: {rupees(view.depositsPaise)}. This is the farmers&apos; money, not
                  income.
                </p>
              </div>
              {view.out.length ? (
                <ul className="border-line divide-line mt-2 divide-y border-y">
                  {view.out.map((one) => (
                    <OutRow key={one.id} one={one} onBack={() => setOpen({ back: one })} />
                  ))}
                </ul>
              ) : (
                <div className="mt-2">
                  <Empty title="Every tool is here." />
                </div>
              )}
            </section>
            {open && 'give' in open && (
              <GiveDialog
                booking={open.give === 'walk-in' ? undefined : open.give}
                types={view.types}
                onClose={close}
              />
            )}
          </div>
        )}
      </Loaded>
      {open && 'back' in open && <TakeBackDialog rental={open.back} onClose={close} />}
    </>
  );
}

function TypeCard({ type }: { type: ToolType }) {
  const repaired = useSave((id: number) => api.post(`/tools/${id}/repaired`));
  return (
    <li className="border-line rounded-xl border p-4">
      <h2>{type.name}</h2>
      <p>
        <span className="text-3xl font-semibold tabular-nums">{type.here.length}</span> of{' '}
        {type.total} here
        <span className="text-soft">, {rupees(type.rate_paise)} per day</span>
      </p>
      {type.damaged.map((tool) => (
        <p key={tool.id} className="mt-2 flex items-center justify-between gap-3">
          <Tag tone="bad">{tool.tag} is damaged</Tag>
          <Button look="quiet" busy={repaired.isPending} onClick={() => repaired.mutate(tool.id)}>
            Repaired
          </Button>
        </p>
      ))}
      <ErrorNote error={repaired.error} />
    </li>
  );
}

const Who = (props: { id: number; farmer: string; village: string; children: React.ReactNode }) => (
  <div className="min-w-0 flex-1 basis-56">
    <p>
      <Link to={`/farmers/${props.id}`} className="font-medium hover:underline">
        {props.farmer}
      </Link>
      , {props.village}
    </p>
    <p className="text-soft">{props.children}</p>
  </div>
);

const WaitingRow = ({ one, onGive }: { one: ToolWaiting; onGive: () => void }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
    <Who id={one.farmer_id} farmer={one.farmer} village={one.village}>
      {one.rental}, {onDay(one.wanted_from)} to {onDay(one.wanted_to)}
    </Who>
    {one.canCollect ? (
      <Button onClick={onGive}>Give</Button>
    ) : (
      <Tag tone="wait">{one.turn ? `Number ${one.turn} in line` : 'Comes later'}</Tag>
    )}
  </li>
);

function OutRow({ one, onBack }: { one: ToolOut; onBack: () => void }) {
  const remind = useSave(() => api.post(`/tool-rentals/${one.id}/remind`));
  const remindedToday = !!one.reminded_at && dayOf(one.reminded_at) === dayFromToday();
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span className="w-16 font-semibold tabular-nums">{one.tag}</span>
      <Who id={one.farmer_id} farmer={one.farmer} village={one.village}>
        <a href={`tel:${one.phone}`} className="tabular-nums hover:underline">
          {phoneNumber(one.phone)}
        </a>
        , since {day(one.out_at)}
      </Who>
      {one.late_days ? (
        <Tag tone="bad">{count(one.late_days, 'day')} late</Tag>
      ) : (
        <Tag>Back {onDay(one.due_on)}</Tag>
      )}
      {one.late_days > 0 && (
        <Button
          look="quiet"
          busy={remind.isPending}
          disabled={remindedToday}
          onClick={() => remind.mutate(undefined)}
        >
          {remindedToday ? 'Reminded today' : 'Remind'}
        </Button>
      )}
      <Button look="plain" onClick={onBack}>
        Take back
      </Button>
      <ErrorNote error={remind.error} />
    </li>
  );
}

/** A damaged tool never leaves. */
const leaves = (now?: Condition) => (now === 'WORN' ? 'WORN' : 'GOOD') as 'GOOD' | 'WORN';

/** Everything is filled in already for a booking: check the tag, take the deposit, press Give. */
function GiveDialog(props: { booking?: ToolWaiting; types: ToolType[]; onClose: () => void }) {
  const { booking, onClose } = props;
  const types = booking
    ? props.types.filter((type) => type.id === booking.rental_type_id)
    : props.types;
  const here = types.flatMap((type) => type.here.map((tool) => ({ ...tool, type: type.name })));
  const [farmer, setFarmer] = useState<Farmer | null>(null);
  const tomorrow = dayFromToday(1);
  const { values, set, errors, check } = useForm({
    toolId: here[0]?.id ?? 0,
    condition: leaves(here[0]?.condition),
    dueOn: booking && booking.wanted_to > tomorrow ? booking.wanted_to : tomorrow,
  });
  const load = useSave((id: number) => api.get<Farmer>(`/farmers/${id}`), setFarmer);
  const save = useSave((input: object) => api.post('/tools/give', input), onClose);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(giveToolInput, {
      ...values,
      bookingId: booking?.id,
      farmerId: farmer?.id,
    });
    if (input) save.mutate(input);
  };
  const who = booking?.farmer ?? farmer?.name;
  if (!here.length)
    return (
      <Dialog title="Give a tool" onClose={onClose}>
        <p>All of them are with farmers or damaged.</p>
      </Dialog>
    );
  if (!who)
    return (
      <Dialog title="Give a tool" onClose={onClose}>
        <FarmerPicker onPick={(id) => load.mutate(id)} />
        <ErrorNote error={load.error} />
      </Dialog>
    );
  return (
    <Dialog title={`Give a tool to ${who}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <SelectBox
          label="Which one?"
          value={values.toolId}
          onChange={(event) => {
            const id = Number(event.target.value);
            set('toolId', id);
            set('condition', leaves(here.find((tool) => tool.id === id)?.condition));
          }}
          error={errors.toolId}
        >
          {here.map((tool) => (
            <option key={tool.id} value={tool.id}>
              {tool.tag}, {tool.type}
            </option>
          ))}
        </SelectBox>
        <Choices
          label="Condition now"
          value={values.condition}
          options={{ GOOD: CONDITIONS.GOOD, WORN: CONDITIONS.WORN }}
          onChange={(condition) => set('condition', condition)}
          error={errors.condition}
        />
        <TextBox
          label="Comes back on"
          type="date"
          min={tomorrow}
          value={values.dueOn}
          onChange={(event) => set('dueOn', event.target.value)}
          error={errors.dueOn}
        />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          {rupees(DEPOSIT_PAISE)} deposit taken, give it
        </Button>
      </form>
    </Dialog>
  );
}

/** The sum is shown while the condition is chosen, with the same rule the bill uses. */
function TakeBackDialog({ rental, onClose }: { rental: ToolOut; onClose: () => void }) {
  const { values, set, errors, check } = useForm({
    condition: 'GOOD' as Condition,
    damageRupees: '',
    damageNote: '',
    damagePhotoId: null as number | null,
  });
  const damaged = values.condition === 'DAMAGED';
  const damageRupees = damaged ? Number(values.damageRupees) || 0 : 0;
  const charge = toolCharge({
    ratePaise: rental.rate_paise,
    depositPaise: rental.deposit_paise,
    out: dayOf(rental.out_at),
    due: rental.due_on,
    back: dayFromToday(),
    damagePaise: Math.max(0, Math.round(damageRupees * 100)),
  });
  const photo = useSave(
    async (file: File) => api.post<{ id: number }>('/tool-photos', await shrinkPhoto(file)),
    ({ id }) => set('damagePhotoId', id),
  );
  const save = useSave((input: object) =>
    api.post<ToolBack>(`/tool-rentals/${rental.id}/take-back`, input),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = check(takeBackInput, {
      ...values,
      damageRupees: damaged ? values.damageRupees : 0,
      shownPaise: charge.onBillPaise,
    });
    if (input) save.mutate(input);
  };
  if (save.data)
    return (
      <Dialog title={`${save.data.tag} is back`} onClose={onClose}>
        <div className="space-y-4">
          <p className="bg-leaf-light flex items-center gap-2 rounded-lg px-4 py-3 text-lg font-semibold">
            <Check className="size-6 shrink-0" aria-hidden />
            {save.data.refundPaise
              ? `Give ${rupees(save.data.refundPaise)} back to ${save.data.farmer}`
              : 'Nothing to give back. The damage used up the deposit.'}
          </p>
          <p>
            {rupees(save.data.onBillPaise)} is on the bill.{' '}
            <Link to={`/bills/${save.data.billId}`} className="text-leaf font-medium">
              See the bill
            </Link>
          </p>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Dialog>
    );
  const perDay = rupees(rental.rate_paise);
  return (
    <Dialog title={`Take ${rental.tag} back from ${rental.farmer}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Choices
          label="Condition now"
          hint={`It left ${CONDITIONS[rental.out_condition].toLowerCase()}`}
          value={values.condition}
          options={CONDITIONS}
          onChange={(condition) => set('condition', condition)}
        />
        {damaged && (
          <>
            <TextBox
              label="What is damaged?"
              value={values.damageNote}
              onChange={(event) => set('damageNote', event.target.value)}
              error={errors.damageNote}
            />
            <TextBox
              label="Repair cost in rupees"
              inputMode="decimal"
              value={values.damageRupees}
              onChange={(event) => set('damageRupees', event.target.value)}
              error={errors.damageRupees}
            />
            <label className="border-line hover:bg-shade has-focus-visible:outline-leaf flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border font-medium has-focus-visible:outline-2">
              <Camera className="size-5" aria-hidden />
              {photo.isPending
                ? 'One moment...'
                : values.damagePhotoId
                  ? 'Photo added. Take it again'
                  : 'Photo of the damage'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) photo.mutate(file);
                  event.target.value = '';
                }}
              />
            </label>
            <ErrorNote error={photo.error} />
          </>
        )}
        <div className="bg-shade rounded-lg p-4">
          <Facts
            rows={[
              ['Rent', `${count(charge.days, 'day')} × ${perDay} = ${rupees(charge.rentPaise)}`],
              [
                'Late',
                charge.lateDays > 0 &&
                  `${count(charge.lateDays, 'day')} × ${perDay} = ${rupees(charge.latePaise)}`,
              ],
              [
                'Damage',
                damageRupees > 0 &&
                  (charge.extraDamagePaise
                    ? `${rupees(damageRupees * 100)}: the whole deposit, and ${rupees(charge.extraDamagePaise)} more`
                    : `${rupees(damageRupees * 100)}, out of the deposit`),
              ],
            ]}
          />
          <p className="mt-3 flex justify-between font-semibold">
            Goes on the bill <span className="tabular-nums">{rupees(charge.onBillPaise)}</span>
          </p>
          <p className="flex justify-between font-semibold">
            Deposit to give back <span className="tabular-nums">{rupees(charge.refundPaise)}</span>
          </p>
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Take it back
        </Button>
      </form>
    </Dialog>
  );
}
