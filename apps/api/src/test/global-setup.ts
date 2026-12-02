import path from 'node:path';
import { fileURLToPath } from 'node:url';

export default async function setup() {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/bossai_test';
  process.env.APP_URL = 'http://localhost:5173';
  process.env.LOG_LEVEL = 'error';
  process.env.ANTHROPIC_API_KEY = '';
  process.env.ANTHROPIC_AUTH_TOKEN = '';

  const { db, pool } = await import('../db/client');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');
  const here = path.dirname(fileURLToPath(import.meta.url));
  await migrate(db, { migrationsFolder: path.resolve(here, '../../drizzle') });
  await pool.end();
}
