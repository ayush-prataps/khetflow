// npm run db:setup  creates the database, applies new migrations, adds demo data if it is empty.
// npm run db:reset  does the same from scratch.
import { config } from '../server/config.ts';
import { ensureDatabase, migrate, wipeDatabase } from './migrate.ts';

await ensureDatabase(config.databaseUrl);
if (process.argv.includes('--fresh')) await wipeDatabase(config.databaseUrl);
await migrate(config.databaseUrl);

const { db } = await import('../server/db.ts');
const { seed } = await import('./seed/index.ts');
const existing = await db.selectFrom('users').select('id').limit(1).executeTakeFirst();
if (existing) console.log('Demo data is already there. Use "npm run db:reset" to start again.');
else await seed();
await db.destroy();
