import type { z } from 'zod';
import { rupees as inRupees } from '@shared/format.ts';
import type { groupRateInput } from '@shared/schemas.ts';
import { db } from '../db.ts';
import { notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';

/** Changes the normal price. A booking copies its price, so this touches new bookings only. */
export async function setPrice(user: CurrentUser, id: number, rupees: number) {
  await db.transaction().execute(async (tx) => {
    const before = await tx
      .selectFrom('rental_types')
      .select('rate_paise')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!before) throw notFound('rental');
    const rate_paise = Math.round(rupees * 100);
    await tx.updateTable('rental_types').set({ rate_paise }).where('id', '=', id).execute();
    const note = `${inRupees(before.rate_paise)} to ${inRupees(rate_paise)}`;
    await logActivity(tx, user.id, 'Changed price', 'rental', id, note);
  });
}

/** Sets the rate a farmer group has agreed, or goes back to the normal price. */
export async function setGroupRate(user: CurrentUser, input: z.output<typeof groupRateInput>) {
  const { groupId: group_id, rentalTypeId: rental_type_id, rupees } = input;
  await db.transaction().execute(async (tx) => {
    if (rupees === null) {
      await tx
        .deleteFrom('group_rates')
        .where('group_id', '=', group_id)
        .where('rental_type_id', '=', rental_type_id)
        .execute();
    } else {
      const rate_paise = Math.round(rupees * 100);
      await tx
        .insertInto('group_rates')
        .values({ group_id, rental_type_id, rate_paise })
        .onConflict((conflict) =>
          conflict.columns(['group_id', 'rental_type_id']).doUpdateSet({ rate_paise }),
        )
        .execute();
    }
    const note = `Machine ${rental_type_id}: ${rupees === null ? 'normal price' : `₹${rupees}`}`;
    await logActivity(tx, user.id, 'Changed agreed rate', 'group', group_id, note);
  });
}

/** Diesel already filled keeps the price of that day. */
export async function setDieselPrice(user: CurrentUser, rupees: number) {
  await db.transaction().execute(async (tx) => {
    const paise_per_litre = Math.round(rupees * 100);
    await tx.updateTable('diesel_price').set({ paise_per_litre }).execute();
    await logActivity(tx, user.id, 'Changed price', 'diesel', 1, inRupees(paise_per_litre));
  });
}
