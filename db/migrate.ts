import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

const folder = new URL('./migrations/', import.meta.url);

/** Creates the database if it is missing. */
export async function ensureDatabase(url: string) {
  const name = databaseName(url);
  const admin = new pg.Client({ connectionString: url.replace(/\/[^/]+$/, '/postgres') });
  await admin.connect();
  const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!found.rowCount) await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
  await admin.end();
}

/** Empties one of our own databases. Refuses to touch any other. */
export async function wipeDatabase(url: string) {
  if (!['khetflow', 'khetflow_test'].includes(databaseName(url))) {
    throw new Error(`Refusing to wipe "${databaseName(url)}": it is not a KhetFlow database.`);
  }
  await withClient(url, (client) =>
    client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'),
  );
}

/** Runs every migration file not yet applied, in order, each in its own transaction. */
export async function migrate(url: string) {
  await withClient(url, async (client) => {
    await client.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = await client.query<{ name: string }>('SELECT name FROM migrations');
    const applied = new Set(done.rows.map((row) => row.name));
    const files = readdirSync(folder).filter((name) => name.endsWith('.sql'));
    for (const name of files.sort()) {
      if (applied.has(name)) continue;
      await client.query('BEGIN');
      await client.query(readFileSync(new URL(name, folder), 'utf8'));
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Applied ${name}`);
    }
  });
}

const databaseName = (url: string) => new URL(url).pathname.slice(1);

async function withClient(url: string, work: (client: pg.Client) => Promise<unknown>) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}
