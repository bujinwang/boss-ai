import type { FastifyInstance } from 'fastify';
import { and, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { SendChatMessageSchema } from '@bossai/shared';
import { db } from '../db/client';
import { chatMessages, notifications } from '../db/schema';
import { assertStoreAccess, getStaffProfile, requireAuth } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

const storeParams = z.object({ storeId: z.uuid() });
const notificationParams = z.object({ notificationId: z.uuid() });

const ChatQuerySchema = z.object({
  // `before` accepts either a message id (stable cursor) or an ISO timestamp.
  before: z.union([z.uuid(), z.string().datetime()]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface ChatRow {
  id: string;
  storeId: string;
  senderName: string;
  senderUserId: string | null;
  senderStaffId: string | null;
  body: string;
  audioFileId: string | null;
  createdAt: Date;
}

function toMessage(row: ChatRow) {
  return {
    id: row.id,
    storeId: row.storeId,
    senderName: row.senderName,
    senderUserId: row.senderUserId,
    senderStaffId: row.senderStaffId,
    body: row.body,
    audioFileId: row.audioFileId,
    createdAt: row.createdAt.toISOString(),
  };
}

function toNotification(row: {
  id: string;
  type: string;
  payload: Record<string, unknown> | null;
  readAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    type: row.type,
    payload: row.payload,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function registerChatRoutes(app: FastifyInstance): Promise<void> {
  app.get('/stores/:storeId/chat', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const query = parseInput(ChatQuerySchema, request.query ?? {});

    let before: Date | undefined;
    if (query.before) {
      if (UUID_RE.test(query.before)) {
        const [cursor] = await db
          .select({ createdAt: chatMessages.createdAt })
          .from(chatMessages)
          .where(
            and(
              eq(chatMessages.id, query.before),
              eq(chatMessages.organizationId, auth.activeOrg.organizationId),
              eq(chatMessages.storeId, storeId),
            ),
          )
          .limit(1);
        if (!cursor) return { messages: [] };
        before = cursor.createdAt;
      } else {
        before = new Date(query.before);
      }
    }

    const conditions = [
      eq(chatMessages.organizationId, auth.activeOrg.organizationId),
      eq(chatMessages.storeId, storeId),
    ];
    if (before) conditions.push(lt(chatMessages.createdAt, before));

    const rows = await db
      .select()
      .from(chatMessages)
      .where(and(...conditions))
      .orderBy(desc(chatMessages.createdAt))
      .limit(query.limit);

    // Fetch newest-first for cursor pagination, then expose oldest→newest.
    return { messages: rows.reverse().map(toMessage) };
  });

  app.post('/stores/:storeId/chat', async (request, reply) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(SendChatMessageSchema.omit({ storeId: true }), request.body);
    const profile = await getStaffProfile(auth);

    const [row] = await db
      .insert(chatMessages)
      .values({
        organizationId: auth.activeOrg.organizationId,
        storeId,
        senderUserId: auth.user.id,
        senderStaffId: profile?.id ?? null,
        senderName: profile?.name ?? auth.user.name,
        body: input.body,
        audioFileId: input.audioFileId ?? null,
      })
      .returning();
    if (!row) throw new Error('Failed to send chat message');

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'chat.send',
      entityType: 'chat_message',
      entityId: row.id,
      metadata: { storeId },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ message: toMessage(row) });
  });

  app.get('/notifications', async (request) => {
    const auth = requireAuth(request);
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, auth.activeOrg.organizationId),
          eq(notifications.userId, auth.user.id),
        ),
      )
      .orderBy(desc(notifications.createdAt));
    return { notifications: rows.map(toNotification) };
  });

  app.post('/notifications/:notificationId/read', async (request) => {
    const auth = requireAuth(request);
    const { notificationId } = parseInput(notificationParams, request.params);
    const [updated] = await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.id, notificationId),
          eq(notifications.organizationId, auth.activeOrg.organizationId),
          eq(notifications.userId, auth.user.id),
        ),
      )
      .returning({ id: notifications.id });
    if (!updated) throw Errors.notFound('通知不存在');

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'notification.read',
      entityType: 'notification',
      entityId: notificationId,
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true as const };
  });
}
