import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createSession } from '../auth/session';
import { hashPassword } from '../auth/password';
import { config } from '../config';
import { db } from '../db/client';
import {
  auditLogs,
  dailySales,
  files,
  integrations,
  memberships,
  organizations,
  staff,
  stores,
  users,
} from '../db/schema';
import {
  authHeaders,
  createTestApp,
  get,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

const PASSWORD = 'CorrectHorse123';

interface StaffSession extends TestSession {
  staffId: string;
  email: string;
}

async function createStaffUser(
  owner: TestSession,
  name: string,
): Promise<StaffSession> {
  const unique = Math.random().toString(36).slice(2, 10);
  const email = `privacy-staff-${unique}@example.com`;
  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: await hashPassword(PASSWORD), name })
    .returning();
  await db.insert(memberships).values({
    organizationId: owner.orgId,
    userId: user.id,
    role: 'staff',
    storeId: owner.storeId,
  });
  const [staffRow] = await db
    .insert(staff)
    .values({
      organizationId: owner.orgId,
      storeId: owner.storeId,
      userId: user.id,
      name,
    })
    .returning();
  const { token } = await createSession(user.id, {});
  return {
    cookie: `bossai_session=${token}`,
    orgId: owner.orgId,
    storeId: owner.storeId,
    userId: user.id,
    email,
    staffId: staffRow.id,
    session: {
      user: { id: user.id, email, name },
      memberships: [],
      activeOrganizationId: owner.orgId,
      activeStoreId: owner.storeId,
    },
  };
}

function del(app: FastifyInstance, url: string, session: TestSession, payload: unknown) {
  return app.inject({
    method: 'DELETE',
    url,
    headers: authHeaders(session.cookie, session.orgId, session.storeId),
    payload: payload as never,
  });
}

describe('privacy: export and account deletion', () => {
  let app: FastifyInstance;
  let session: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    session = await registerOwner(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('exports the caller account data without secrets', async () => {
    await db.insert(staff).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      userId: session.userId,
      name: '王老板',
    });

    const response = await get(app, '/api/v1/me/export', session);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['cache-control']).toBe('private, no-store');

    const body = response.json();
    expect(body.format).toBe('bossai-account-export');
    expect(body.account.email).toBe(session.session.user.email);
    expect(body.memberships).toHaveLength(1);
    expect(body.memberships[0].organizationId).toBe(session.orgId);
    expect(body.staffProfiles).toHaveLength(1);

    const raw = response.body;
    expect(raw).not.toContain('passwordHash');
    expect(raw).not.toContain('password_hash');
    expect(raw).not.toContain('tokenHash');
  });

  it('exports the whole organization for owners and never exposes integration tokens', async () => {
    await db.insert(dailySales).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      date: '2025-06-01',
      channel: 'pos_cash',
      grossCents: 10_000,
      feesCents: 0,
      netCents: 10_000,
      source: 'manual',
    });
    await db.insert(integrations).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      provider: 'square',
      status: 'connected',
      accessTokenEncrypted: 'v1.super-secret-access-token',
      metadata: { locationId: 'LOC1' },
    });

    const response = await get(app, '/api/v1/organization/export', session);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.format).toBe('bossai-organization-export');
    expect(body.organization.id).toBe(session.orgId);
    expect(body.stores).toHaveLength(1);
    expect(body.dailySales).toHaveLength(1);
    expect(body.integrations).toHaveLength(1);
    expect(body.integrations[0].accessTokenEncrypted).toBeUndefined();
    expect(body.integrations[0].metadata).toEqual({ locationId: 'LOC1' });
    expect(response.body).not.toContain('super-secret-access-token');
    expect(response.body).not.toContain('passwordHash');

    const staffSession = await createStaffUser(session, '店员');
    const forbidden = await get(app, '/api/v1/organization/export', staffSession);
    expect(forbidden.statusCode).toBe(403);
  });

  it('refuses to delete the last owner account', async () => {
    const response = await del(app, '/api/v1/me', session, {
      password: PASSWORD,
      confirmation: 'DELETE',
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain('唯一老板');

    const [user] = await db.select().from(users).where(eq(users.id, session.userId));
    expect(user).toBeDefined();
  });

  it('deletes a staff login, sessions and membership while keeping employment records', async () => {
    const staffSession = await createStaffUser(session, '离职员工');
    await db.insert(dailySales).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      date: '2025-06-02',
      channel: 'pos_cash',
      grossCents: 1_000,
      feesCents: 0,
      netCents: 1_000,
      source: 'manual',
    });

    const wrongPassword = await del(app, '/api/v1/me', staffSession, {
      password: 'WrongPassword123',
      confirmation: 'DELETE',
    });
    expect(wrongPassword.statusCode).toBe(400);

    const wrongConfirmation = await del(app, '/api/v1/me', staffSession, {
      password: PASSWORD,
      confirmation: 'delete',
    });
    expect(wrongConfirmation.statusCode).toBe(400);

    const response = await del(app, '/api/v1/me', staffSession, {
      password: PASSWORD,
      confirmation: 'DELETE',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    expect(await db.select().from(users).where(eq(users.id, staffSession.userId))).toHaveLength(0);
    expect(
      await db.select().from(memberships).where(eq(memberships.userId, staffSession.userId)),
    ).toHaveLength(0);
    const [employmentRecord] = await db
      .select()
      .from(staff)
      .where(eq(staff.id, staffSession.staffId));
    expect(employmentRecord?.userId).toBeNull();

    const audit = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.organizationId, session.orgId),
          eq(auditLogs.action, 'user.account_delete'),
        ),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.entityId).toBe(staffSession.userId);
  });

  it('requires the exact organization name and password, then cascades and removes uploads', async () => {
    const storageKey = `${session.orgId}/privacy-test-file`;
    const filePath = path.resolve(config.uploadDir, storageKey);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, 'receipt');
    await db.insert(files).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      uploadedBy: session.userId,
      storageKey,
      filename: 'receipt.png',
      contentType: 'image/png',
      size: 7,
    });

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, session.orgId));

    const wrongName = await del(app, '/api/v1/organization', session, {
      password: PASSWORD,
      confirmation: '错误名称',
    });
    expect(wrongName.statusCode).toBe(400);

    const wrongPassword = await del(app, '/api/v1/organization', session, {
      password: 'WrongPassword123',
      confirmation: org!.name,
    });
    expect(wrongPassword.statusCode).toBe(400);

    const response = await del(app, '/api/v1/organization', session, {
      password: PASSWORD,
      confirmation: org!.name,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    expect(
      await db.select().from(organizations).where(eq(organizations.id, session.orgId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(stores).where(eq(stores.organizationId, session.orgId)),
    ).toHaveLength(0);
    // The user account survives; only the organization and its data are removed.
    expect(await db.select().from(users).where(eq(users.id, session.userId))).toHaveLength(1);

    await expect(stat(filePath)).rejects.toThrow();

    const audit = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'organization.account_delete'));
    expect(audit).toHaveLength(1);
    expect(audit[0]?.organizationId).toBeNull();
    expect(audit[0]?.entityId).toBe(session.orgId);

    await rm(path.resolve(config.uploadDir, session.orgId), { recursive: true, force: true });
  });

  it('aborts organization deletion when the subscription cannot be cancelled', async () => {
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, session.orgId));
    await db
      .update(organizations)
      .set({ stripeSubscriptionId: 'sub_test_not_cancellable' })
      .where(eq(organizations.id, session.orgId));

    const response = await del(app, '/api/v1/organization', session, {
      password: PASSWORD,
      confirmation: org!.name,
    });
    expect(response.statusCode).toBe(503);
    expect(
      await db.select().from(organizations).where(eq(organizations.id, session.orgId)),
    ).toHaveLength(1);
  });

  it('forbids non-owners from deleting the organization', async () => {
    const staffSession = await createStaffUser(session, '店员');
    const response = await del(app, '/api/v1/organization', staffSession, {
      password: PASSWORD,
      confirmation: '任何名称',
    });
    expect(response.statusCode).toBe(403);
  });
});
