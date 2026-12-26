import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import pg from 'pg';
import { config } from './config.ts';
import type { DB } from './db-types.ts';

// Whole paise and ids fit safely in a JavaScript number. Dates stay as 'YYYY-MM-DD' text.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const isTest = process.env.NODE_ENV === 'test';

export const pool = new pg.Pool({
  connectionString: isTest ? config.testDatabaseUrl : config.databaseUrl,
  max: 20,
  options: config.appNow ? `-c app.now=${config.appNow}` : undefined,
});

export const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });

/** Rule functions accept either the database or an open transaction. */
export type Db = Kysely<DB> | Transaction<DB>;
