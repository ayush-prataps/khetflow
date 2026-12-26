import { ensureDatabase, migrate, wipeDatabase } from '../db/migrate.ts';
import { config } from '../server/config.ts';

/** Starts every run from an empty test database built by the real migrations. */
export default async function setup() {
  await ensureDatabase(config.testDatabaseUrl);
  await wipeDatabase(config.testDatabaseUrl);
  await migrate(config.testDatabaseUrl);
}
