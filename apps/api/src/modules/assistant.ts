import type { FastifyInstance } from 'fastify';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { DecideProposalSchema, SendAssistantMessageSchema } from '@bossai/shared';
import { requireAuth } from '../auth/context';
import { db } from '../db/client';
import { aiProposals, aiThreads } from '../db/schema';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import { executeProposal } from '../services/assistant-tools';
import { getThread, listThreads, sendAssistantMessage } from '../services/assistant';

function proposalResponse(row: typeof aiProposals.$inferSelect) {
  return {
    id: row.id,
    type: row.type,
    summary: row.summary,
    payload: row.payload,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function registerAssistantRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/assistant/messages',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const auth = requireAuth(request);
      const input = parseInput(SendAssistantMessageSchema, request.body);
      return sendAssistantMessage({
        auth,
        threadId: input.threadId,
        storeId: input.storeId ?? null,
        message: input.message,
        ip: request.ip,
        requestId: request.id,
      });
    },
  );

  app.get('/assistant/threads', async (request) => {
    const auth = requireAuth(request);
    const threads = await listThreads(auth);
    return {
      threads: threads.map((t) => ({
        id: t.id,
        title: t.title,
        storeId: t.storeId,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    };
  });

  app.get('/assistant/threads/:threadId', async (request) => {
    const auth = requireAuth(request);
    const { threadId } = parseInput(
      z.object({ threadId: z.uuid() }),
      request.params,
    );
    const result = await getThread(auth, threadId);
    return {
      thread: {
        id: result.thread.id,
        title: result.thread.title,
        storeId: result.thread.storeId,
        createdAt: result.thread.createdAt.toISOString(),
        updatedAt: result.thread.updatedAt.toISOString(),
      },
      messages: result.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
      proposals: result.proposals.map(proposalResponse),
    };
  });

  app.post('/assistant/proposals/:proposalId/decision', async (request) => {
    const auth = requireAuth(request);
    const { proposalId } = parseInput(
      z.object({ proposalId: z.uuid() }),
      request.params,
    );
    const input = parseInput(DecideProposalSchema, request.body);

    const [proposal] = await db
      .select()
      .from(aiProposals)
      .where(
        and(
          eq(aiProposals.id, proposalId),
          eq(aiProposals.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!proposal) throw Errors.notFound('提案不存在');

    const [thread] = await db
      .select({ userId: aiThreads.userId })
      .from(aiThreads)
      .where(
        and(
          eq(aiThreads.id, proposal.threadId),
          eq(aiThreads.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!thread || thread.userId !== auth.user.id) {
      throw Errors.forbidden('只能确认自己发起的提案');
    }
    if (proposal.status !== 'proposed') {
      throw Errors.conflict('该提案已处理或已过期');
    }
    if (proposal.expiresAt.getTime() < Date.now()) {
      throw Errors.conflict('该提案已过期，请重新发起');
    }
    if (auth.activeOrg.role === 'staff' && proposal.type !== 'create_task') {
      throw Errors.forbidden('员工只能确认任务类提案');
    }

    if (input.decision === 'reject') {
      const [updated] = await db
        .update(aiProposals)
        .set({ status: 'rejected', confirmedBy: auth.user.id })
        .where(
          and(
            eq(aiProposals.id, proposalId),
            eq(aiProposals.organizationId, auth.activeOrg.organizationId),
            eq(aiProposals.status, 'proposed'),
          ),
        )
        .returning();
      if (!updated) throw Errors.conflict('该提案已处理或已过期');
      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'assistant.proposal.rejected',
        entityType: 'ai_proposal',
        entityId: proposalId,
        ip: request.ip,
        requestId: request.id,
      });
      return {
        proposal: updated ? proposalResponse(updated) : proposalResponse(proposal),
        result: null,
      };
    }

    // Atomically claim the proposal so two concurrent confirmations cannot both
    // execute it. On failure the claim is released for a retry.
    const [claimed] = await db
      .update(aiProposals)
      .set({ status: 'confirmed' })
      .where(
        and(
          eq(aiProposals.id, proposalId),
          eq(aiProposals.organizationId, auth.activeOrg.organizationId),
          eq(aiProposals.status, 'proposed'),
          gt(aiProposals.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!claimed) throw Errors.conflict('该提案已处理或已过期');

    let result: Record<string, unknown>;
    try {
      result = await executeProposal({
        proposal: claimed,
        auth,
        ip: request.ip,
        requestId: request.id,
      });
    } catch (error) {
      await db
        .update(aiProposals)
        .set({ status: 'proposed' })
        .where(and(eq(aiProposals.id, proposalId), eq(aiProposals.status, 'confirmed')));
      throw error;
    }
    const [updated] = await db
      .select()
      .from(aiProposals)
      .where(eq(aiProposals.id, proposalId))
      .limit(1);
    return {
      proposal: updated ? proposalResponse(updated) : proposalResponse(proposal),
      result,
    };
  });
}
