import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import type { z } from 'zod';
import { toAcres, type AreaUnit } from '@shared/area.ts';
import { phoneNumber } from '@shared/format.ts';
import type { farmerInput, farmerListQuery, fieldInput, newFarmerInput } from '@shared/schemas.ts';
import { db, type Db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { logActivity } from './activity.ts';
import { headsStay } from './groups.ts';
import type { CurrentUser } from './login.ts';
import { billRows } from './payments.ts';

const PAGE = 30;

const farmers = () =>
  db
    .selectFrom('farmers as f')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .leftJoin('farmer_groups as g', 'g.id', 'f.group_id')
    .select([
      'f.id',
      'f.name',
      'f.phone',
      'f.village_id',
      'v.name as village',
      'f.group_id',
      'g.name as group',
    ])
    .select((eb) =>
      jsonArrayFrom(
        eb
          .selectFrom('fields as x')
          .innerJoin('villages as xv', 'xv.id', 'x.village_id')
          .select([
            'x.id',
            'x.name',
            'x.area_acres',
            'x.said_value',
            'x.said_unit',
            'x.village_id',
            'xv.name as village',
          ])
          .whereRef('x.farmer_id', '=', 'f.id')
          .orderBy('x.id'),
      ).as('fields'),
    );

export async function listFarmers({ search, villageId, page }: z.output<typeof farmerListQuery>) {
  let query = farmers();
  let total = db
    .selectFrom('farmers as f')
    .innerJoin('villages as v', 'v.id', 'f.village_id')
    .select((eb) => eb.fn.countAll<number>().as('total'));
  if (villageId) {
    query = query.where('f.village_id', '=', villageId);
    total = total.where('f.village_id', '=', villageId);
  }
  if (search) {
    const words = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = search.replace(/\D/g, '');
    const matches = sql<boolean>`(f.name ILIKE ${words} OR v.name ILIKE ${words}
      OR (${digits} <> '' AND f.phone LIKE ${`%${digits}%`}))`;
    query = query.where(matches);
    total = total.where(matches);
  }
  const [rows, counted] = await Promise.all([
    query
      .orderBy('f.name')
      .orderBy('f.id')
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .execute(),
    total.executeTakeFirstOrThrow(),
  ]);
  return { rows, total: counted.total, pageSize: PAGE };
}

/** A returning farmer is found by phone, with village and fields already filled in. */
export const farmersByPhone = (phone: string) =>
  farmers().where('f.phone', '=', phone).orderBy('f.id').execute();

/** Everyone in a village or group, for booking many families in one go. */
export function families(filter: { villageId?: number; groupId?: number }) {
  let query = farmers().select((eb) =>
    jsonArrayFrom(
      eb
        .selectFrom('bookings as b')
        .select(['b.field_id', 'b.rental_type_id', 'b.token_no'])
        .whereRef('b.farmer_id', '=', 'f.id')
        .where('b.status', 'in', ['WAITING', 'SCHEDULED']),
    ).as('booked'),
  );
  if (filter.villageId) query = query.where('f.village_id', '=', filter.villageId);
  if (filter.groupId) query = query.where('f.group_id', '=', filter.groupId);
  return query.orderBy('f.name').limit(200).execute();
}

export async function getFarmer(id: number) {
  const farmer = await farmers().where('f.id', '=', id).executeTakeFirst();
  if (!farmer) throw notFound('farmer');
  const [{ has_pin }, bookings, messages, bills] = await Promise.all([
    db
      .selectFrom('farmers')
      .select(sql<boolean>`pin_hash IS NOT NULL`.as('has_pin'))
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('bookings as b')
      .innerJoin('rental_types as r', 'r.id', 'b.rental_type_id')
      .leftJoin('fields as x', 'x.id', 'b.field_id')
      .select([
        'b.id',
        'b.token_no',
        'b.status',
        'b.wanted_from',
        'b.wanted_to',
        'b.acres',
        'b.asked_at',
        'b.unit',
      ])
      .leftJoin('jobs as j', (join) =>
        join.onRef('j.booking_id', '=', 'b.id').on('j.status', '<>', 'CALLED_OFF'),
      )
      .leftJoin('tool_rentals as o', 'o.booking_id', 'b.id')
      .select([
        'r.name as rental',
        'r.code',
        'x.name as field',
        'j.planned_start',
        'j.id as job_id',
      ])
      .select(['b.follow_up_of', 'b.cancelled_reason', 'o.id as tool_out'])
      .where('b.farmer_id', '=', id)
      .orderBy('b.id', 'desc')
      .limit(50)
      .execute(),
    db
      .selectFrom('messages')
      .select(['id', 'body', 'status', 'created_at'])
      .where('farmer_id', '=', id)
      .orderBy('id', 'desc')
      .limit(20)
      .execute(),
    billRows(db).where('i.farmer_id', '=', id).orderBy('i.id', 'desc').execute(),
  ]);
  return { ...farmer, has_pin, bookings, messages, bills };
}

export async function addFarmer(user: CurrentUser, input: z.output<typeof newFarmerInput>) {
  const others = await farmersByPhone(input.phone);
  if (others.length && !input.sharedPhone) {
    const names = others.map((other) => `${other.name} (${other.village})`).join(', ');
    throw new AppError(
      409,
      `${phoneNumber(input.phone)} already belongs to ${names}. Is this a different person?`,
      {
        code: 'PHONE_IN_USE',
      },
    );
  }
  return db.transaction().execute(async (tx) => {
    const farmer = await tx
      .insertInto('farmers')
      .values({
        name: input.name,
        phone: input.phone,
        village_id: input.villageId,
        group_id: input.groupId ?? null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (input.field)
      await insertField(tx, farmer.id, { ...input.field, villageId: input.villageId });
    await logActivity(tx, user.id, 'Added farmer', 'farmer', farmer.id);
    return farmer;
  });
}

export async function updateFarmer(
  user: CurrentUser,
  id: number,
  input: z.output<typeof farmerInput>,
) {
  await db.transaction().execute(async (tx) => {
    // The old number may now belong to someone else, so a new number needs a new PIN.
    await tx
      .deleteFrom('sessions')
      .where(
        sql<boolean>`farmer_id IN (SELECT id FROM farmers WHERE id = ${id} AND phone <> ${input.phone})`,
      )
      .execute();
    const changed = await tx
      .updateTable('farmers')
      .set({
        pin_hash: sql`CASE WHEN phone = ${input.phone} THEN pin_hash END`,
        name: input.name,
        phone: input.phone,
        village_id: input.villageId,
        group_id: input.groupId ?? null,
      })
      .where('id', '=', id)
      .returning('id')
      .executeTakeFirst();
    if (!changed) throw notFound('farmer');
    await headsStay(tx, [id]);
    await logActivity(tx, user.id, 'Changed details', 'farmer', id);
  });
}

export async function addField(
  user: CurrentUser,
  farmerId: number,
  input: z.output<typeof fieldInput>,
) {
  return db.transaction().execute(async (tx) => {
    const farmer = await tx
      .selectFrom('farmers')
      .select('id')
      .where('id', '=', farmerId)
      .executeTakeFirst();
    if (!farmer) throw notFound('farmer');
    const field = await insertField(tx, farmerId, input);
    await logActivity(tx, user.id, 'Added field', 'field', field.id, `${field.area_acres} acres`);
    return field;
  });
}

export async function updateField(
  user: CurrentUser,
  id: number,
  input: z.output<typeof fieldInput>,
) {
  await db.transaction().execute(async (tx) => {
    const before = await tx
      .selectFrom('fields')
      .select('area_acres')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!before) throw notFound('field');
    const area = await acresIn(tx, input.villageId, input.size, input.unit);
    await tx
      .updateTable('fields')
      .set({
        name: input.name,
        village_id: input.villageId,
        area_acres: area,
        said_value: input.size,
        said_unit: input.unit,
      })
      .where('id', '=', id)
      .execute();
    await logActivity(
      tx,
      user.id,
      'Changed field',
      'field',
      id,
      `${before.area_acres} acres to ${area} acres`,
    );
  });
}

async function insertField(tx: Db, farmerId: number, input: z.output<typeof fieldInput>) {
  return tx
    .insertInto('fields')
    .values({
      farmer_id: farmerId,
      village_id: input.villageId,
      name: input.name,
      area_acres: await acresIn(tx, input.villageId, input.size, input.unit),
      said_value: input.size,
      said_unit: input.unit,
    })
    .returning(['id', 'area_acres'])
    .executeTakeFirstOrThrow();
}

/** Used for sizes entered from now on. A saved field keeps its acres until someone changes that field. */
export async function setBigha(user: CurrentUser, districtId: number, acres_per_bigha: number) {
  await db.transaction().execute(async (tx) => {
    const before = await tx
      .selectFrom('districts')
      .select('acres_per_bigha')
      .where('id', '=', districtId)
      .forUpdate()
      .executeTakeFirst();
    if (!before) throw notFound('district');
    await tx
      .updateTable('districts')
      .set({ acres_per_bigha })
      .where('id', '=', districtId)
      .execute();
    const note = `${before.acres_per_bigha} acre to ${acres_per_bigha} acre`;
    await logActivity(tx, user.id, 'Changed bigha size', 'district', districtId, note);
  });
}

/** The village decides the district, and the district decides how big a bigha is. */
async function acresIn(tx: Db, villageId: number, size: number, unit: AreaUnit) {
  const district = await tx
    .selectFrom('villages as v')
    .innerJoin('districts as d', 'd.id', 'v.district_id')
    .select('d.acres_per_bigha')
    .where('v.id', '=', villageId)
    .executeTakeFirst();
  if (!district) throw notFound('village');
  const area = toAcres(size, unit, district.acres_per_bigha);
  if (area <= 0)
    throw new AppError(400, 'That field is too small to save.', { fields: { size: 'Too small' } });
  return area;
}
