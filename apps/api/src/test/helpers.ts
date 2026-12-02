import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app';
import { pool } from '../db/client';

export async function createTestApp(): Promise<FastifyInstance> {
  return buildApp();
}

export async function resetDatabase(): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE
      notifications,
      ai_proposals,
      ai_messages,
      ai_threads,
      audit_logs,
      files,
      integrations,
      tax_reminders,
      payroll_lines,
      payroll_runs,
      tasks,
      chat_messages,
      expenses,
      reconciliation_items,
      reconciliations,
      daily_sales,
      payables,
      goods_receipts,
      purchase_order_lines,
      purchase_orders,
      inventory_counts,
      skus,
      suppliers,
      time_entries,
      shift_swap_requests,
      shifts,
      schedule_rules,
      staff_stores,
      staff,
      memberships,
      stores,
      organizations,
      auth_tokens,
      sessions,
      users
    RESTART IDENTITY CASCADE
  `);
}

export interface TestSession {
  cookie: string;
  orgId: string;
  storeId: string;
  userId: string;
  session: {
    user: { id: string; email: string; name: string };
    memberships: unknown[];
    activeOrganizationId: string;
    activeStoreId: string;
  };
}

export function authHeaders(cookie: string, orgId?: string, storeId?: string) {
  return {
    cookie,
    'x-requested-with': 'XMLHttpRequest',
    'content-type': 'application/json',
    ...(orgId ? { 'x-org-id': orgId } : {}),
    ...(storeId ? { 'x-store-id': storeId } : {}),
  };
}

export async function registerOwner(
  app: FastifyInstance,
  overrides: Partial<{
    email: string;
    password: string;
    name: string;
    organizationName: string;
    storeName: string;
  }> = {},
): Promise<TestSession> {
  const unique = Math.random().toString(36).slice(2, 10);
  const email = overrides.email ?? `owner-${unique}@example.com`;
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: {
      'x-requested-with': 'XMLHttpRequest',
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
    },
    payload: {
      email,
      password: overrides.password ?? 'CorrectHorse123',
      name: overrides.name ?? '王老板',
      organizationName: overrides.organizationName ?? `测试茶饮 ${unique}`,
      storeName: overrides.storeName ?? '市中心店',
      timezone: 'America/Edmonton',
    },
  });
  if (response.statusCode !== 201) {
    throw new Error(`registerOwner failed: ${response.statusCode} ${response.body}`);
  }
  const envelope = response.json() as { session: TestSession['session'] };
  const body = envelope.session;
  const rawSetCookie = response.headers['set-cookie'];
  const setCookie = Array.isArray(rawSetCookie) ? rawSetCookie[0] : rawSetCookie;
  if (!setCookie) throw new Error('registerOwner did not set a session cookie');
  const cookie = setCookie.split(';')[0] ?? '';
  return {
    cookie,
    orgId: body.activeOrganizationId,
    storeId: body.activeStoreId,
    userId: body.user.id,
    session: body,
  };
}

export async function post(
  app: FastifyInstance,
  url: string,
  session: TestSession,
  payload?: unknown,
) {
  return app.inject({
    method: 'POST',
    url,
    headers: authHeaders(session.cookie, session.orgId, session.storeId),
    payload: payload as never,
  });
}

export async function get(app: FastifyInstance, url: string, session: TestSession) {
  return app.inject({
    method: 'GET',
    url,
    headers: authHeaders(session.cookie, session.orgId, session.storeId),
  });
}
