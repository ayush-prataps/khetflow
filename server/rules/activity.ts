import { now } from '../clock.ts';
import type { Db } from '../db.ts';

/** Keeps who did what, and why, next to the change itself. */
export const logActivity = (
  tx: Db,
  userId: number | null,
  action: string,
  entity:
    | 'request'
    | 'booking'
    | 'farmer'
    | 'field'
    | 'operator'
    | 'group'
    | 'staff'
    | 'rental'
    | 'job'
    | 'district'
    | 'machine'
    | 'part'
    | 'tool'
    | 'bill'
    | 'payment'
    | 'loan'
    | 'claim'
    | 'diesel',
  entityId: number,
  note?: string,
) =>
  tx
    .insertInto('activity_log')
    .values({ user_id: userId, action, entity, entity_id: entityId, note: note ?? null, at: now() })
    .execute();
