import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import type { z } from 'zod';
import type { newRequestInput, requestListQuery } from '@shared/schemas.ts';
import { db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { callNoted } from '../messaging/hindi.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';
import { saveMessages, sendWaitingMessages } from './messages.ts';

const PAGE = 30;

/** Saves any call, missed call, voice note or visit. Only a phone number is needed. */
export async function addRequest(
  user: CurrentUser | null,
  input: z.output<typeof newRequestInput>,
) {
  const saved = await db.transaction().execute(async (tx) => {
    const request = await tx
      .insertInto('requests')
      .values({
        source: input.source,
        phone: input.phone,
        note: input.note,
        audio_file_id: input.audioFileId ?? null,
        taken_by: user?.id ?? null,
      })
      // Ringing again keeps the first time, so nobody loses their place by calling twice.
      .onConflict((conflict) =>
        conflict
          .column('phone')
          .where('status', '=', 'NEW')
          .where('source', '=', 'MISSED_CALL')
          .doUpdateSet({ times_called: sql`requests.times_called + 1` }),
      )
      .returning(['id', 'times_called'])
      .executeTakeFirstOrThrow();
    if (input.source === 'MISSED_CALL' && request.times_called === 1) {
      await saveMessages(tx, [
        { toPhone: input.phone, kind: 'CALL_NOTED', body: callNoted(), requestId: request.id },
      ]);
    }
    return request;
  });
  await sendWaitingMessages();
  return saved;
}

const requests = () =>
  db
    .selectFrom('requests as q')
    .leftJoin('users as u', 'u.id', 'q.handled_by')
    .select([
      'q.id',
      'q.source',
      'q.phone',
      'q.note',
      'q.audio_file_id',
      'q.received_at',
      'q.times_called',
      'q.status',
      'q.closed_reason',
      'q.handled_at',
      'u.name as handled_by',
    ])
    .select((eb) =>
      jsonArrayFrom(
        eb
          .selectFrom('farmers as f')
          .innerJoin('villages as v', 'v.id', 'f.village_id')
          .select(['f.id', 'f.name', 'v.name as village'])
          .whereRef('f.phone', '=', 'q.phone')
          .orderBy('f.id'),
      ).as('farmers'),
    );

/** Open requests come oldest first, so the longest wait is always on top. */
export async function listRequests({ status, page }: z.output<typeof requestListQuery>) {
  const [rows, counted] = await Promise.all([
    requests()
      .where('q.status', '=', status)
      .orderBy(
        status === 'NEW' ? 'q.received_at' : 'q.handled_at',
        status === 'NEW' ? 'asc' : 'desc',
      )
      .orderBy('q.id')
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .execute(),
    db
      .selectFrom('requests')
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .where('status', '=', status)
      .executeTakeFirstOrThrow(),
  ]);
  return { rows, total: counted.total, pageSize: PAGE };
}

export async function getRequest(id: number) {
  const request = await requests().where('q.id', '=', id).executeTakeFirst();
  if (!request) throw notFound('request');
  return request;
}

/** A request leaves the list only by becoming a booking or by being closed with a reason. */
export async function closeRequest(user: CurrentUser, id: number, reason: string) {
  await db.transaction().execute(async (tx) => {
    const closed = await tx
      .updateTable('requests')
      .set({
        status: 'CLOSED',
        closed_reason: reason,
        handled_by: user.id,
        handled_at: sql<Date>`app_now()`,
      })
      .where('id', '=', id)
      .where('status', '=', 'NEW')
      .returning('id')
      .executeTakeFirst();
    if (!closed) throw new AppError(409, 'Someone has already dealt with this request.');
    await logActivity(tx, user.id, 'Closed request', 'request', id, reason);
  });
}
