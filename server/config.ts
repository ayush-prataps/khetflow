import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://localhost:5432/khetflow',
  testDatabaseUrl: process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/khetflow_test',
  port: Number(process.env.API_PORT ?? 4000),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  seedPassword: process.env.SEED_PASSWORD ?? '',
  /** PIN of the farmers in the demo data. */
  seedPin: process.env.SEED_PIN ?? '',
  uploadsDir: 'uploads',
  /** Set only for tests and the demo. Normally the real clock is used. */
  appNow: process.env.APP_NOW ?? '',
};
