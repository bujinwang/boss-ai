import path from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { config } from './config';
import { closeDatabase, db } from './db/client';
import { logger } from './lib/logger';

const MIGRATION_LOCK_ID = 723_911_001;

async function main() {
  const migrationsFolder = path.join(config.repoRoot, 'apps/api/drizzle');
  logger.info({ migrationsFolder }, 'running database migrations');

  // Prevent two replicas from running migrations concurrently on startup.
  await db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK_ID})`);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await db.execute(sql`select pg_advisory_unlock(${MIGRATION_LOCK_ID})`);
  }

  logger.info('database migrations complete');
  await closeDatabase();
}

main().catch((error) => {
  logger.fatal({ err: error }, 'migration failed');
  process.exit(1);
});
