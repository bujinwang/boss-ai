import { eq } from 'drizzle-orm';
import { EmailSchema, PasswordSchema } from '@bossai/shared';
import { config } from './config';
import { db, closeDatabase } from './db/client';
import { memberships, organizations, scheduleRules, stores, users } from './db/schema';
import { hashPassword } from './auth/password';
import { logger } from './lib/logger';

/**
 * Bootstrap a local owner account. This is intentionally NOT demo business data:
 * production orgs start empty and import their own stores/staff/SKUs.
 */
async function main() {
  if (config.isProduction && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to seed in production. Set ALLOW_PROD_SEED=true only for a controlled bootstrap.');
  }
  const email = EmailSchema.parse(process.env.SEED_EMAIL ?? 'owner@example.com');
  const password = PasswordSchema.parse(
    process.env.SEED_PASSWORD ?? 'ChangeMe-At-Least-12-Characters1',
  );
  const name = process.env.SEED_NAME ?? 'Owner';
  const orgName = process.env.SEED_ORG ?? 'My Restaurant Group';
  const storeName = process.env.SEED_STORE ?? 'Main Store';

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    logger.info({ email }, 'seed user already exists; no changes');
    await closeDatabase();
    return;
  }

  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ email, passwordHash, name }).returning();
    if (!user) throw new Error('failed to create seed user');
    const [org] = await tx
      .insert(organizations)
      .values({ name: orgName, plan: 'trial', trialEndsAt: new Date(Date.now() + 14 * 86400000) })
      .returning({ id: organizations.id });
    if (!org) throw new Error('failed to create seed organization');
    const [store] = await tx
      .insert(stores)
      .values({ organizationId: org.id, name: storeName, shortName: storeName.slice(0, 40), city: 'Edmonton', timezone: 'America/Edmonton' })
      .returning({ id: stores.id });
    if (!store) throw new Error('failed to create seed store');
    await tx.insert(memberships).values({ organizationId: org.id, userId: user.id, role: 'owner' });
    await tx.insert(scheduleRules).values({ storeId: store.id });
  });

  logger.info({ email }, 'seed owner created');
  await closeDatabase();
}

main().catch((error) => {
  logger.fatal({ err: error }, 'seed failed');
  process.exit(1);
});
