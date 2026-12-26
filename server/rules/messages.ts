import { now } from '../clock.ts';
import { db, type Db } from '../db.ts';
import { sender } from '../messaging/sender.ts';

const PAGE = 30;

interface NewMessage {
  toPhone: string;
  kind:
    | 'BOOKED'
    | 'MOVED'
    | 'CALLED_OFF'
    | 'REST_BOOKED'
    | 'STRAW_BOOKED'
    | 'TOOL_LATE'
    | 'BREAKDOWN'
    | 'PAID'
    | 'PAYMENT_UNDONE'
    | 'BILL_DUE';
  body: string;
  farmerId?: number;
  requestId?: number;
  bookingId?: number;
}

/** Saves messages inside the caller's transaction, so nothing is booked without its message. */
export async function saveMessages(tx: Db, messages: NewMessage[]) {
  if (!messages.length) return;
  await tx
    .insertInto('messages')
    .values(
      messages.map((message) => ({
        to_phone: message.toPhone,
        kind: message.kind,
        body: message.body,
        farmer_id: message.farmerId ?? null,
        request_id: message.requestId ?? null,
        booking_id: message.bookingId ?? null,
        created_at: now(),
      })),
    )
    .execute();
}

/** Sends everything still waiting. Safe to call twice at once: each message is picked up once. */
export async function sendWaitingMessages() {
  await db.transaction().execute(async (tx) => {
    const waiting = await tx
      .selectFrom('messages')
      .select(['id', 'to_phone', 'body'])
      .where('status', '=', 'WAITING')
      .orderBy('id')
      .limit(200)
      .forUpdate()
      .skipLocked()
      .execute();
    const results = await Promise.allSettled(
      waiting.map((message) => sender.send(message.to_phone, message.body)),
    );
    const ids = (wanted: string) =>
      waiting.filter((_, i) => results[i]?.status === wanted).map((message) => message.id);
    const [sent, failed] = [ids('fulfilled'), ids('rejected')];
    if (sent.length)
      await tx
        .updateTable('messages')
        .set({ status: 'SENT', sent_at: now() })
        .where('id', 'in', sent)
        .execute();
    if (failed.length)
      await tx
        .updateTable('messages')
        .set({ status: 'FAILED' })
        .where('id', 'in', failed)
        .execute();
  });
}

export async function listMessages(page: number) {
  const rows = await db
    .selectFrom('messages as m')
    .leftJoin('farmers as f', 'f.id', 'm.farmer_id')
    .select([
      'm.id',
      'm.to_phone',
      'm.body',
      'm.status',
      'm.created_at',
      'm.farmer_id',
      'f.name as farmer',
    ])
    .orderBy('m.created_at', 'desc')
    .orderBy('m.id', 'desc')
    .limit(PAGE)
    .offset((page - 1) * PAGE)
    .execute();
  const { total } = await db
    .selectFrom('messages')
    .select((eb) => eb.fn.countAll<number>().as('total'))
    .executeTakeFirstOrThrow();
  return { rows, total, pageSize: PAGE };
}
