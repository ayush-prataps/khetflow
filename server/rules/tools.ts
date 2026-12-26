import { sql } from 'kysely';
import type { z } from 'zod';
import type { Condition } from '@shared/labels.ts';
import { daysBetween, dayOf } from '@shared/days.ts';
import { rupees } from '@shared/format.ts';
import type { giveToolInput, takeBackInput } from '@shared/schemas.ts';
import { DEPOSIT_PAISE, toolCharge } from '@shared/tool.ts';
import { now, today } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { AppError, invalid, notFound } from '../errors.ts';
import { toolLate } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import { addToolToBill } from './bills.ts';
import { turnInLine } from './bookings.ts';
import type { CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';

/** Every tool with where it is now. */
const tools = (tx: Db) =>
  tx
    .selectFrom('tools as t')
    .leftJoin('tool_rentals as o', (join) =>
      join.onRef('o.tool_id', '=', 't.id').on('o.returned_at', 'is', null),
    )
    .select(['t.id', 't.tag', 't.rental_type_id', 'o.id as rental_id'])
    .select((eb) => eb.ref('t.condition').$castTo<Condition>().as('condition'))
    .orderBy('t.id');

/** Farmers whose day to collect has come, in the order they asked. */
const inLine = (tx: Db) =>
  tx
    .selectFrom('bookings')
    .select(['id', 'rental_type_id', turnInLine.as('turn')])
    .where('unit', '=', 'DAY')
    .where('status', '=', 'WAITING')
    .where('wanted_from', '<=', today());

const out = (tx: Db) =>
  tx
    .selectFrom('tool_rentals as o')
    .innerJoin('tools as t', 't.id', 'o.tool_id')
    .innerJoin('bookings as b', 'b.id', 'o.booking_id')
    .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
    .innerJoin('farmers as f', 'f.id', 'o.farmer_id')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .select(['o.id', 'o.booking_id', 'o.tool_id', 'o.farmer_id', 'o.out_at', 'o.due_on'])
    .select(['o.deposit_paise', 'o.reminded_at', 't.tag', 'r.name as rental', 'r.code'])
    .select(['b.token_no', 'b.rate_paise', 'f.name as farmer', 'f.phone', 'v.name as village'])
    .select((eb) => eb.ref('o.out_condition').$castTo<Condition>().as('out_condition'))
    .select(sql<number>`greatest(0, ${today()}::date - o.due_on)`.as('late_days'))
    .where('o.returned_at', 'is', null);

/** Which tool is with whom, who is late, and who is next in line. */
export async function toolsView() {
  const [types, all, line, waiting, withFarmers] = await Promise.all([
    db
      .selectFrom('rental_types')
      .select(['id', 'code', 'name', 'rate_paise'])
      .where('unit', '=', 'DAY')
      .orderBy('sort_order')
      .execute(),
    tools(db).execute(),
    inLine(db).execute(),
    db
      .selectFrom('bookings as b')
      .innerJoin('farmers as f', 'f.id', 'b.farmer_id')
      .innerJoin('villages as v', 'v.id', 'f.village_id')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .select(['b.id', 'b.token_no', 'b.rental_type_id', 'b.wanted_from', 'b.wanted_to'])
      .select(['b.asked_at', 'b.farmer_id', 'f.name as farmer', 'f.phone', 'v.name as village'])
      .select('r.name as rental')
      .where('b.unit', '=', 'DAY')
      .where('b.status', '=', 'WAITING')
      .orderBy('b.wanted_from')
      .orderBy('b.asked_at')
      .orderBy('b.id')
      .execute(),
    // The longest late comes first.
    out(db).orderBy('o.due_on').orderBy('o.id').execute(),
  ]);
  const here = (typeId: number) =>
    all.filter(
      (tool) => tool.rental_type_id === typeId && !tool.rental_id && tool.condition !== 'DAMAGED',
    );
  return {
    types: types.map((type) => ({
      ...type,
      total: all.filter((tool) => tool.rental_type_id === type.id).length,
      here: here(type.id).map(({ id, tag, condition }) => ({ id, tag, condition })),
      damaged: all
        .filter((tool) => tool.rental_type_id === type.id && tool.condition === 'DAMAGED')
        .map(({ id, tag }) => ({ id, tag })),
    })),
    waiting: waiting.map((booking) => {
      const turn = line.find((one) => one.id === booking.id)?.turn ?? null;
      return {
        ...booking,
        turn,
        /** As many farmers can collect now as there are tools here, in the order they asked. */
        canCollect: turn !== null && turn <= here(booking.rental_type_id).length,
      };
    }),
    out: withFarmers,
    /** Deposits belong to the farmers, so they are shown apart and never counted as earned. */
    depositsPaise: withFarmers.reduce((sum, one) => sum + one.deposit_paise, 0),
  };
}

/** How many of each tool a farmer could take home now, after those already in line. */
export async function toolsFree(tx: Db = db) {
  const [all, line] = await Promise.all([tools(tx).execute(), inLine(tx).execute()]);
  const free = new Map<number, number>();
  for (const tool of all) {
    const isHere = !tool.rental_id && tool.condition !== 'DAMAGED';
    free.set(tool.rental_type_id, (free.get(tool.rental_type_id) ?? 0) + (isHere ? 1 : 0));
  }
  for (const { rental_type_id } of line)
    free.set(rental_type_id, (free.get(rental_type_id) ?? 0) - 1);
  return new Map([...free].map(([id, left]) => [id, Math.max(0, left)]));
}

/** Hands a tool over, to the next in line or to someone who walked in while there are enough. */
export const giveTool = (user: CurrentUser, input: z.output<typeof giveToolInput>) =>
  db.transaction().execute(async (tx) => {
    if (input.dueOn <= today()) throw invalid({ dueOn: 'It comes back tomorrow at the earliest' });
    // One hand-over at a time, so two people cannot both give the last tool.
    await sql`SELECT pg_advisory_xact_lock(hashtext('khetflow tools'))`.execute(tx);
    const tool = await tools(tx).where('t.id', '=', input.toolId).executeTakeFirst();
    if (!tool) throw notFound('tool');
    if (tool.rental_id) throw new AppError(409, `${tool.tag} is already with a farmer.`);
    if (tool.condition === 'DAMAGED') throw new AppError(409, `${tool.tag} is damaged.`);

    const free = (await toolsFree(tx)).get(tool.rental_type_id) ?? 0;
    const line = (await inLine(tx).execute()).filter(
      (one) => one.rental_type_id === tool.rental_type_id,
    );
    let booking: { id: number; farmer_id: number };
    if (input.bookingId) {
      const found = await tx
        .selectFrom('bookings')
        .select(['id', 'farmer_id', 'rental_type_id', 'wanted_from'])
        .where('id', '=', input.bookingId)
        .where('status', '=', 'WAITING')
        .executeTakeFirst();
      if (!found) throw new AppError(409, 'This booking was already collected or cancelled.');
      if (found.rental_type_id !== tool.rental_type_id)
        throw new AppError(400, `${tool.tag} is not what this farmer booked.`);
      const turn = line.find((one) => one.id === found.id)?.turn;
      // With enough for everyone in line, anyone may come first.
      if (free === 0 && (!turn || turn > (await hereNow(tx, tool.rental_type_id))))
        throw new AppError(409, 'Others asked before this farmer. Give it to them first.');
      booking = found;
    } else {
      if (free === 0)
        throw new AppError(
          409,
          `All of these are promised to ${line.length} farmers who asked first. Make a booking, and this farmer gets the next turn.`,
        );
      booking = await bookWalkIn(tx, user, input.farmerId!, tool.rental_type_id, input.dueOn);
    }
    const late = await out(tx)
      .where('o.farmer_id', '=', booking.farmer_id)
      .where('o.due_on', '<', today())
      .executeTakeFirst();
    if (late)
      throw new AppError(
        409,
        `${late.farmer} still has ${late.tag}, ${late.late_days} days late. It has to come back first.`,
        { code: 'TOOL_LATE' },
      );
    const rental = await tx
      .insertInto('tool_rentals')
      .values({
        booking_id: booking.id,
        tool_id: tool.id,
        farmer_id: booking.farmer_id,
        deposit_paise: DEPOSIT_PAISE,
        out_at: now(),
        out_condition: input.condition,
        given_by: user.id,
        due_on: input.dueOn,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx
      .updateTable('bookings')
      .set({ status: 'SCHEDULED' })
      .where('id', '=', booking.id)
      .execute();
    await setCondition(tx, tool.id, input.condition);
    await logActivity(tx, user.id, 'Gave tool', 'tool', tool.id, `due ${input.dueOn}`);
    return rental;
  });

const setCondition = (tx: Db, toolId: number, condition: Condition) =>
  tx.updateTable('tools').set({ condition }).where('id', '=', toolId).execute();

const hereNow = async (tx: Db, typeId: number) =>
  (await tools(tx).execute()).filter(
    (one) => one.rental_type_id === typeId && !one.rental_id && one.condition !== 'DAMAGED',
  ).length;

/** Someone at the counter gets a booking too, so every tool that goes out has one. */
async function bookWalkIn(
  tx: Db,
  user: CurrentUser,
  farmerId: number,
  rentalTypeId: number,
  dueOn: string,
) {
  const [farmer, rental] = await Promise.all([
    tx.selectFrom('farmers').select('phone').where('id', '=', farmerId).executeTakeFirst(),
    tx
      .selectFrom('rental_types')
      .select('rate_paise')
      .where('id', '=', rentalTypeId)
      .executeTakeFirstOrThrow(),
  ]);
  if (!farmer) throw notFound('farmer');
  const request = await tx
    .insertInto('requests')
    .values({
      source: 'WALK_IN',
      phone: farmer.phone,
      status: 'BOOKED',
      taken_by: user.id,
      handled_by: user.id,
      handled_at: sql<Date>`app_now()`,
    })
    .returning(['id', 'received_at'])
    .executeTakeFirstOrThrow();
  return tx
    .insertInto('bookings')
    .values({
      request_id: request.id,
      farmer_id: farmerId,
      rental_type_id: rentalTypeId,
      wanted_from: today(),
      wanted_to: dueOn,
      asked_at: request.received_at,
      unit: 'DAY',
      rate_paise: rental.rate_paise,
      created_by: user.id,
    })
    .returning(['id', 'farmer_id'])
    .executeTakeFirstOrThrow();
}

/** Takes a tool back and writes the bill. Late days are counted by the calendar, not by staff. */
export const takeBack = (user: CurrentUser, id: number, input: z.output<typeof takeBackInput>) =>
  db.transaction().execute(async (tx) => {
    const rental = await out(tx).where('o.id', '=', id).forUpdate('o').executeTakeFirst();
    if (!rental) throw new AppError(409, 'This tool has already come back.');
    const charge = toolCharge({
      ratePaise: rental.rate_paise,
      depositPaise: rental.deposit_paise,
      out: dayOf(rental.out_at),
      due: rental.due_on,
      back: today(),
      damagePaise: Math.round(input.damageRupees * 100),
    });
    if (charge.onBillPaise !== input.shownPaise)
      throw new AppError(409, 'The amount is different now. Please show it to the farmer again.');
    if (input.damagePhotoId) {
      const photo = await tx
        .selectFrom('files')
        .select('id')
        .where('id', '=', input.damagePhotoId)
        .where('kind', '=', 'TOOL_PHOTO')
        .executeTakeFirst();
      if (!photo) throw notFound('photo');
    }
    await tx
      .updateTable('tool_rentals')
      .set({
        returned_at: now(),
        in_condition: input.condition,
        taken_by: user.id,
        damage_paise: Math.round(input.damageRupees * 100),
        damage_note: input.condition === 'DAMAGED' ? input.damageNote : null,
        damage_photo_id: input.condition === 'DAMAGED' ? (input.damagePhotoId ?? null) : null,
      })
      .where('id', '=', id)
      .execute();
    await setCondition(tx, rental.tool_id, input.condition);
    await tx
      .updateTable('bookings')
      .set({ status: 'DONE' })
      .where('id', '=', rental.booking_id)
      .execute();
    const billId = await addToolToBill(tx, {
      rentalId: id,
      farmerId: rental.farmer_id,
      ratePaise: rental.rate_paise,
      ...charge,
    });
    await logActivity(tx, user.id, 'Took tool back', 'tool', rental.tool_id, input.condition);
    return { billId, farmer: rental.farmer, tag: rental.tag, ...charge };
  });

/** A repaired tool can be given out again. */
export const toolRepaired = (user: CurrentUser, id: number) =>
  db.transaction().execute(async (tx) => {
    const tool = await tx
      .updateTable('tools')
      .set({ condition: 'GOOD' })
      .where('id', '=', id)
      .where('condition', '=', 'DAMAGED')
      .returning('id')
      .executeTakeFirst();
    if (!tool) throw notFound('damaged tool');
    await logActivity(tx, user.id, 'Repaired tool', 'tool', id);
  });

/** Sends one Hindi reminder to a farmer who is late. Once a day is enough. */
export async function remindLate(user: CurrentUser, id: number) {
  await db.transaction().execute(async (tx) => {
    const rental = await out(tx).where('o.id', '=', id).forUpdate('o').executeTakeFirst();
    if (!rental?.late_days) throw new AppError(409, 'This tool is not late.');
    if (rental.reminded_at && daysBetween(dayOf(rental.reminded_at), today()) < 1)
      throw new AppError(409, `${rental.farmer} was already reminded today.`);
    await tx.updateTable('tool_rentals').set({ reminded_at: now() }).where('id', '=', id).execute();
    await saveMessages(tx, [
      {
        toPhone: rental.phone,
        kind: 'TOOL_LATE',
        body: toolLate({
          farmer: rental.farmer,
          token: rental.token_no,
          code: rental.code,
          tag: rental.tag,
          due: rental.due_on,
          lateDays: rental.late_days,
          rupees: rupees(rental.rate_paise),
        }),
        farmerId: rental.farmer_id,
        bookingId: rental.booking_id,
      },
    ]);
    await logActivity(tx, user.id, 'Reminded farmer', 'tool', rental.tool_id);
  });
  await sendWaitingMessages();
}
