import { sql } from 'kysely';

/**
 * The fair order, in one place: whoever asked first picks first, counted per kind of machine.
 * Two requests at the same moment go by the order they were saved.
 */
export const turnInQueue = sql<number>`
  (row_number() OVER (PARTITION BY rental_type_id ORDER BY asked_at, id))::int`;
