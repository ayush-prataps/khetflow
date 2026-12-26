import type { z } from 'zod';
import type { groupRateInput } from '@shared/schemas.ts';
import { db } from '../db.ts';
import { logActivity } from './activity.ts';
import type { CurrentUser } from './login.ts';

/** Sets the rate a farmer group has agreed, or goes back to the normal rate. */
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
    const note = `Machine ${rental_type_id}: ${rupees === null ? 'normal rate' : `₹${rupees}`}`;
    await logActivity(tx, user.id, 'Changed agreed rate', 'group', group_id, note);
  });
}
