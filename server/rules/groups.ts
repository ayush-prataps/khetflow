import type { z } from 'zod';
import type { groupInput } from '@shared/schemas.ts';
import { db, type Db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';

/** Saves a new farmer group or changes one. The families sent are the whole list: others leave it. */
export async function saveGroup(
  user: CurrentUser,
  input: z.output<typeof groupInput>,
  id?: number,
) {
  return db.transaction().execute(async (tx) => {
    const members = [...new Set(input.memberIds)];
    const values = {
      name: input.name,
      village_id: input.villageId,
      head_farmer_id: input.headFarmerId,
    };
    const group = await (
      id
        ? tx.updateTable('farmer_groups').set(values).where('id', '=', id).returning('id')
        : tx.insertInto('farmer_groups').values(values).returning('id')
    ).executeTakeFirst();
    if (!group) throw notFound('group');
    await tx
      .updateTable('farmers')
      .set({ group_id: null })
      .where('group_id', '=', group.id)
      .where('id', 'not in', members)
      .execute();
    const joined = await tx
      .updateTable('farmers')
      .set({ group_id: group.id })
      .where('id', 'in', members)
      .returning('id')
      .execute();
    if (joined.length !== members.length) throw notFound('farmer');
    await headsStay(tx, members);
    const action = id ? 'Changed group' : 'Added group';
    await logActivity(tx, user.id, action, 'group', group.id, `${members.length} families`);
    return group;
  });
}

/** The families stay saved and pay the normal price from now on. Bookings already made keep theirs. */
export async function deleteGroup(user: CurrentUser, id: number) {
  await db.transaction().execute(async (tx) => {
    const group = await tx
      .selectFrom('farmer_groups')
      .select('name')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!group) throw notFound('group');
    await tx.updateTable('farmers').set({ group_id: null }).where('group_id', '=', id).execute();
    await tx.deleteFrom('group_rates').where('group_id', '=', id).execute();
    await tx.deleteFrom('farmer_groups').where('id', '=', id).execute();
    await logActivity(tx, user.id, 'Deleted group', 'group', id, group.name);
  });
}

/** Refuses a change that takes a head out of the group they speak for. */
export async function headsStay(tx: Db, farmerIds: number[]) {
  const left = await tx
    .selectFrom('farmer_groups as g')
    .innerJoin('farmers as f', 'f.id', 'g.head_farmer_id')
    .select(['g.name as group', 'f.name as head'])
    .where('f.id', 'in', farmerIds)
    .where((eb) => eb('f.group_id', 'is distinct from', eb.ref('g.id')))
    .executeTakeFirst();
  if (left)
    throw new AppError(
      409,
      `${left.head} is the head of ${left.group}. Choose another head for that group first.`,
    );
}
