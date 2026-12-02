import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../config';
import * as schema from './schema';

const { Pool } = pg;

export function createPool(): pg.Pool {
  return new Pool({
    connectionString: config.DATABASE_URL,
    max: config.DATABASE_POOL_MAX,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : undefined,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export const pool = createPool();
export const db = drizzle(pool, { schema });
export type Database = typeof db;

export async function closeDatabase(): Promise<void> {
  await pool.end();
}
