import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { aiProposals, aiThreads, tasks } from '../db/schema';
import {
  authHeaders,
  createTestApp,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

async function createProposal(
  session: TestSession,
  overrides: Partial<{
    type: string;
    payload: Record<string, unknown>;
    status: string;
    expiresAt: Date;
  }> = {},
) {
  const [thread] = await db
    .insert(aiThreads)
    .values({
      organizationId: session.orgId,
      userId: session.userId,
      storeId: session.storeId,
      title: 'test thread',
    })
    .returning();
  if (!thread) throw new Error('thread insert failed');
  const [proposal] = await db
    .insert(aiProposals)
    .values({
      organizationId: session.orgId,
      threadId: thread.id,
      type: overrides.type ?? 'create_task',
      summary: '创建任务：测试清洁',
      payload: overrides.payload ?? {
        storeId: session.storeId,
        title: '测试清洁',
        kind: 'cleaning',
        assigneeStaffId: null,
        dueAt: null,
      },
      status: (overrides.status ?? 'proposed') as 'proposed',
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 10 * 60 * 1000),
    })
    .returning();
  if (!proposal) throw new Error('proposal insert failed');
  return proposal;
}

describe('assistant proposals', () => {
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

  it('returns 503 when the AI key is not configured', async () => {
    const response = await post(app, '/api/v1/assistant/messages', session, {
      message: '今天收的钱对得上吗',
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('NOT_CONFIGURED');
  });

  it('executes a confirmed task proposal and records the proposal state', async () => {
    const proposal = await createProposal(session);
    const response = await post(
      app,
      `/api/v1/assistant/proposals/${proposal.id}/decision`,
      session,
      { decision: 'confirm' },
    );
    expect(response.statusCode).toBe(200);
    expect(response.json().proposal.status).toBe('executed');

    const created = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.storeId, session.storeId), eq(tasks.title, '测试清洁')));
    expect(created).toHaveLength(1);

    const [stored] = await db
      .select()
      .from(aiProposals)
      .where(eq(aiProposals.id, proposal.id));
    expect(stored?.status).toBe('executed');
  });

  it('rejects a proposal without side effects', async () => {
    const proposal = await createProposal(session);
    const response = await post(
      app,
      `/api/v1/assistant/proposals/${proposal.id}/decision`,
      session,
      { decision: 'reject' },
    );
    expect(response.statusCode).toBe(200);
    expect(response.json().proposal.status).toBe('rejected');
    const created = await db.select().from(tasks);
    expect(created).toHaveLength(0);
  });

  it('does not execute expired proposals', async () => {
    const proposal = await createProposal(session, { expiresAt: new Date(Date.now() - 1000) });
    const response = await post(
      app,
      `/api/v1/assistant/proposals/${proposal.id}/decision`,
      session,
      { decision: 'confirm' },
    );
    expect(response.statusCode).toBe(409);
  });

  it('does not allow another tenant to decide a proposal', async () => {
    const proposal = await createProposal(session);
    const other = await registerOwner(app, { email: 'other-ai@example.com' });
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/assistant/proposals/${proposal.id}/decision`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
      payload: { decision: 'confirm' },
    });
    expect(response.statusCode).toBe(404);
  });

  it('refuses a proposal targeting a store outside the tenant', async () => {
    const other = await registerOwner(app, { email: 'other-store@example.com' });
    const proposal = await createProposal(session, {
      payload: {
        storeId: other.storeId,
        title: '越权任务',
        kind: 'other',
        assigneeStaffId: null,
        dueAt: null,
      },
    });
    const response = await post(
      app,
      `/api/v1/assistant/proposals/${proposal.id}/decision`,
      session,
      { decision: 'confirm' },
    );
    expect(response.statusCode).toBe(403);
  });
});
