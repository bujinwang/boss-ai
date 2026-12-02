import { db } from '../db/client';
import { auditLogs } from '../db/schema';
import { logger } from '../lib/logger';

export interface AuditInput {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  requestId?: string | null;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? null,
      ip: input.ip ?? null,
      requestId: input.requestId ?? null,
    });
  } catch (error) {
    // Audit failures must not break the user's request, but must be visible.
    logger.error({ err: error, input }, 'failed to record audit log');
  }
}
