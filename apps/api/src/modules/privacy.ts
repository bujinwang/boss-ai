import { rm } from 'node:fs/promises';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { and, count, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/context';
import { verifyPassword } from '../auth/password';
import { clearSessionCookie, revokeSessionByToken } from '../auth/session';
import { config } from '../config';
import { db } from '../db/client';
import {
  aiMessages,
  aiProposals,
  aiThreads,
  auditLogs,
  chatMessages,
  dailySales,
  expenses,
  files,
  goodsReceipts,
  integrations,
  inventoryCounts,
  memberships,
  notifications,
  organizations,
  payables,
  payrollLines,
  payrollRuns,
  purchaseOrderLines,
  purchaseOrders,
  reconciliationItems,
  reconciliations,
  scheduleRules,
  shiftSwapRequests,
  shifts,
  skus,
  staff,
  staffStores,
  stores,
  suppliers,
  tasks,
  taxReminders,
  timeEntries,
  users,
} from '../db/schema';
import { AppError, Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import { createStripeClient } from '../services/stripe-billing';
import { contentDispositionFor, resolveStoragePath } from './files';

const DeleteConfirmationSchema = z.object({
  password: z.string().min(1, '请输入当前密码').max(128),
  confirmation: z.string().trim().min(1, '请输入确认文字').max(120),
});

function sendJsonDownload(reply: FastifyReply, filename: string, payload: unknown) {
  reply.header('content-type', 'application/json; charset=utf-8');
  reply.header('content-disposition', contentDispositionFor(filename));
  reply.header('cache-control', 'private, no-store');
  return reply.send(JSON.stringify(payload, null, 2));
}

async function verifyOwnPassword(userId: string, password: string): Promise<void> {
  const [row] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) throw Errors.notFound('用户不存在');
  const valid = await verifyPassword(row.passwordHash, password);
  if (!valid) throw Errors.badRequest('当前密码不正确');
}

async function buildAccountExport(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw Errors.notFound('用户不存在');

  const membershipRows = await db
    .select({
      organizationId: memberships.organizationId,
      organizationName: organizations.name,
      role: memberships.role,
      storeId: memberships.storeId,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(eq(memberships.userId, userId));

  const staffRows = await db.select().from(staff).where(eq(staff.userId, userId));
  const staffIds = staffRows.map((row) => row.id);
  const hasStaff = staffIds.length > 0;

  const shiftRows = hasStaff
    ? await db.select().from(shifts).where(inArray(shifts.staffId, staffIds))
    : [];
  const timeEntryRows = hasStaff
    ? await db.select().from(timeEntries).where(inArray(timeEntries.staffId, staffIds))
    : [];
  const swapRows = hasStaff
    ? await db
        .select()
        .from(shiftSwapRequests)
        .where(
          or(
            inArray(shiftSwapRequests.requestedByStaffId, staffIds),
            inArray(shiftSwapRequests.targetStaffId, staffIds),
          ),
        )
    : [];
  const payrollRows = hasStaff
    ? await db
        .select({
          line: payrollLines,
          run: {
            periodStart: payrollRuns.periodStart,
            periodEnd: payrollRuns.periodEnd,
            taxYear: payrollRuns.taxYear,
            status: payrollRuns.status,
          },
        })
        .from(payrollLines)
        .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
        .where(inArray(payrollLines.staffId, staffIds))
    : [];

  const chatRows = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.senderUserId, userId));
  const threadRows = await db.select().from(aiThreads).where(eq(aiThreads.userId, userId));
  const threadIds = threadRows.map((row) => row.id);
  const aiMessageRows = threadIds.length
    ? await db.select().from(aiMessages).where(inArray(aiMessages.threadId, threadIds))
    : [];
  const notificationRows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId));
  const uploadedFileRows = await db
    .select({
      id: files.id,
      storeId: files.storeId,
      filename: files.filename,
      contentType: files.contentType,
      size: files.size,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(eq(files.uploadedBy, userId));
  const auditRows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.actorUserId, userId));

  return {
    format: 'bossai-account-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerifiedAt: user.emailVerifiedAt,
      disabledAt: user.disabledAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    memberships: membershipRows,
    staffProfiles: staffRows,
    shifts: shiftRows,
    timeEntries: timeEntryRows,
    shiftSwapRequests: swapRows,
    payrollLines: payrollRows.map((row) => ({ ...row.line, run: row.run })),
    chatMessages: chatRows,
    aiThreads: threadRows,
    aiMessages: aiMessageRows,
    notifications: notificationRows,
    uploadedFiles: uploadedFileRows,
    auditLogs: auditRows,
    notes: [
      '密码哈希、登录会话和一次性令牌出于安全原因不包含在导出中。',
      '上传文件仅导出元数据，二进制内容不在 JSON 中。',
    ],
  };
}

async function buildOrganizationExport(organizationId: string) {
  const [organization] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (!organization) throw Errors.notFound('组织不存在');

  const storeRows = await db
    .select()
    .from(stores)
    .where(eq(stores.organizationId, organizationId));
  const storeIds = storeRows.map((row) => row.id);

  const memberRows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      disabledAt: users.disabledAt,
      createdAt: users.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.organizationId, organizationId));

  const membershipRows = await db
    .select()
    .from(memberships)
    .where(eq(memberships.organizationId, organizationId));

  const scheduleRuleRows = storeIds.length
    ? await db.select().from(scheduleRules).where(inArray(scheduleRules.storeId, storeIds))
    : [];

  const staffRows = await db.select().from(staff).where(eq(staff.organizationId, organizationId));
  const staffIds = staffRows.map((row) => row.id);
  const staffStoreRows = storeIds.length
    ? await db.select().from(staffStores).where(inArray(staffStores.storeId, storeIds))
    : [];

  const shiftRows = await db
    .select()
    .from(shifts)
    .where(eq(shifts.organizationId, organizationId));
  const swapRows = await db
    .select()
    .from(shiftSwapRequests)
    .where(eq(shiftSwapRequests.organizationId, organizationId));
  const timeEntryRows = await db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.organizationId, organizationId));

  const supplierRows = await db
    .select()
    .from(suppliers)
    .where(eq(suppliers.organizationId, organizationId));
  const skuRows = await db.select().from(skus).where(eq(skus.organizationId, organizationId));
  const inventoryCountRows = await db
    .select()
    .from(inventoryCounts)
    .where(eq(inventoryCounts.organizationId, organizationId));
  const purchaseOrderRows = await db
    .select()
    .from(purchaseOrders)
    .where(eq(purchaseOrders.organizationId, organizationId));
  const purchaseOrderIds = purchaseOrderRows.map((row) => row.id);
  const purchaseOrderLineRows = purchaseOrderIds.length
    ? await db
        .select()
        .from(purchaseOrderLines)
        .where(inArray(purchaseOrderLines.purchaseOrderId, purchaseOrderIds))
    : [];
  const goodsReceiptRows = await db
    .select()
    .from(goodsReceipts)
    .where(eq(goodsReceipts.organizationId, organizationId));
  const payableRows = await db
    .select()
    .from(payables)
    .where(eq(payables.organizationId, organizationId));

  const salesRows = await db
    .select()
    .from(dailySales)
    .where(eq(dailySales.organizationId, organizationId));
  const reconciliationRows = await db
    .select()
    .from(reconciliations)
    .where(eq(reconciliations.organizationId, organizationId));
  const reconciliationIds = reconciliationRows.map((row) => row.id);
  const reconciliationItemRows = reconciliationIds.length
    ? await db
        .select()
        .from(reconciliationItems)
        .where(inArray(reconciliationItems.reconciliationId, reconciliationIds))
    : [];
  const expenseRows = await db
    .select()
    .from(expenses)
    .where(eq(expenses.organizationId, organizationId));

  const taskRows = await db.select().from(tasks).where(eq(tasks.organizationId, organizationId));
  const chatRows = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.organizationId, organizationId));

  const payrollRunRows = await db
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.organizationId, organizationId));
  const payrollRunIds = payrollRunRows.map((row) => row.id);
  const payrollLineRows = payrollRunIds.length
    ? await db
        .select()
        .from(payrollLines)
        .where(inArray(payrollLines.payrollRunId, payrollRunIds))
    : [];
  const taxReminderRows = await db
    .select()
    .from(taxReminders)
    .where(eq(taxReminders.organizationId, organizationId));

  // Tokens are secrets even for the owner; export only connection metadata.
  const integrationRows = await db
    .select({
      id: integrations.id,
      provider: integrations.provider,
      storeId: integrations.storeId,
      status: integrations.status,
      metadata: integrations.metadata,
      expiresAt: integrations.expiresAt,
      lastSyncAt: integrations.lastSyncAt,
      lastError: integrations.lastError,
      createdAt: integrations.createdAt,
      updatedAt: integrations.updatedAt,
    })
    .from(integrations)
    .where(eq(integrations.organizationId, organizationId));

  const fileRows = await db
    .select({
      id: files.id,
      storeId: files.storeId,
      uploadedBy: files.uploadedBy,
      filename: files.filename,
      contentType: files.contentType,
      size: files.size,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(eq(files.organizationId, organizationId));

  const auditRows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.organizationId, organizationId));

  const aiThreadRows = await db
    .select()
    .from(aiThreads)
    .where(eq(aiThreads.organizationId, organizationId));
  const aiThreadIds = aiThreadRows.map((row) => row.id);
  const aiMessageRows = aiThreadIds.length
    ? await db.select().from(aiMessages).where(inArray(aiMessages.threadId, aiThreadIds))
    : [];
  const aiProposalRows = await db
    .select()
    .from(aiProposals)
    .where(eq(aiProposals.organizationId, organizationId));
  const notificationRows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.organizationId, organizationId));

  return {
    format: 'bossai-organization-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    organization,
    stores: storeRows,
    members: memberRows,
    memberships: membershipRows,
    scheduleRules: scheduleRuleRows,
    staff: staffRows,
    staffStores: staffStoreRows,
    shifts: shiftRows,
    shiftSwapRequests: swapRows,
    timeEntries: timeEntryRows,
    suppliers: supplierRows,
    skus: skuRows,
    inventoryCounts: inventoryCountRows,
    purchaseOrders: purchaseOrderRows,
    purchaseOrderLines: purchaseOrderLineRows,
    goodsReceipts: goodsReceiptRows,
    payables: payableRows,
    dailySales: salesRows,
    reconciliations: reconciliationRows,
    reconciliationItems: reconciliationItemRows,
    expenses: expenseRows,
    tasks: taskRows,
    chatMessages: chatRows,
    payrollRuns: payrollRunRows,
    payrollLines: payrollLineRows,
    taxReminders: taxReminderRows,
    integrations: integrationRows,
    files: fileRows,
    auditLogs: auditRows,
    aiThreads: aiThreadRows,
    aiMessages: aiMessageRows,
    aiProposals: aiProposalRows,
    notifications: notificationRows,
    notes: [
      '集成访问令牌已排除；需要重新连接才能恢复第三方同步。',
      `文件仅导出元数据（共 ${fileRows.length} 个）；二进制内容仍保存在服务器上。`,
      '密码哈希、登录会话和一次性令牌不包含在导出中。',
    ],
    staffCount: staffIds.length,
  };
}

export async function registerPrivacyRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/me/export',
    { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      const exportData = await buildAccountExport(auth.user.id);
      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'privacy.account_export',
        entityType: 'user',
        entityId: auth.user.id,
        ip: request.ip,
        requestId: request.id,
      });
      return sendJsonDownload(reply, 'bossai-account-export.json', exportData);
    },
  );

  app.get(
    '/organization/export',
    { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const auth = requireRole(request, ['owner']);
      const exportData = await buildOrganizationExport(auth.activeOrg.organizationId);
      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'privacy.organization_export',
        entityType: 'organization',
        entityId: auth.activeOrg.organizationId,
        ip: request.ip,
        requestId: request.id,
      });
      return sendJsonDownload(reply, 'bossai-organization-export.json', exportData);
    },
  );

  app.delete('/me', async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(DeleteConfirmationSchema, request.body);
    if (input.confirmation !== 'DELETE') {
      throw Errors.badRequest('请输入 DELETE 确认删除账号');
    }
    await verifyOwnPassword(auth.user.id, input.password);

    const membershipRows = await db
      .select({
        organizationId: memberships.organizationId,
        organizationName: organizations.name,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(eq(memberships.userId, auth.user.id));

    const soleOwnedOrganizations: string[] = [];
    for (const membership of membershipRows) {
      if (membership.role !== 'owner') continue;
      const [{ value: owners }] = await db
        .select({ value: count() })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, membership.organizationId),
            eq(memberships.role, 'owner'),
          ),
        );
      if (Number(owners) <= 1) soleOwnedOrganizations.push(membership.organizationName);
    }
    if (soleOwnedOrganizations.length > 0) {
      throw Errors.conflict(
        `你是以下组织的唯一老板：${soleOwnedOrganizations.join('、')}。请先转让所有权或删除组织，再删除账号。`,
      );
    }

    await db.transaction(async (tx) => {
      await tx
        .update(staff)
        .set({ userId: null, updatedAt: new Date() })
        .where(eq(staff.userId, auth.user.id));
      await tx.delete(users).where(eq(users.id, auth.user.id));
    });

    clearSessionCookie(reply);
    for (const membership of membershipRows) {
      await recordAudit({
        organizationId: membership.organizationId,
        actorUserId: null,
        action: 'user.account_delete',
        entityType: 'user',
        entityId: auth.user.id,
        metadata: { deletedAt: new Date().toISOString() },
        ip: request.ip,
        requestId: request.id,
      });
    }

    return { ok: true };
  });

  app.delete('/organization', async (request, reply) => {
    const auth = requireRole(request, ['owner']);
    const organizationId = auth.activeOrg.organizationId;
    const input = parseInput(DeleteConfirmationSchema, request.body);

    const [organization] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!organization) throw Errors.notFound('组织不存在');
    if (input.confirmation !== organization.name) {
      throw Errors.badRequest('请输入完整组织名称以确认删除');
    }
    await verifyOwnPassword(auth.user.id, input.password);

    if (organization.stripeSubscriptionId) {
      if (!config.STRIPE_SECRET_KEY) throw Errors.notConfigured('Stripe 账单');
      try {
        await createStripeClient().subscriptions.cancel(organization.stripeSubscriptionId);
      } catch (error) {
        request.log.error({ err: error }, 'failed to cancel Stripe subscription during deletion');
        throw new AppError(
          502,
          'BILLING_CANCEL_FAILED',
          '无法取消现有订阅，请稍后重试，或先在订阅门户取消后再删除组织。',
        );
      }
    }

    const fileRows = await db
      .select({ storageKey: files.storageKey })
      .from(files)
      .where(eq(files.organizationId, organizationId));

    await db.delete(organizations).where(eq(organizations.id, organizationId));

    for (const file of fileRows) {
      try {
        await rm(resolveStoragePath(file.storageKey), { force: true });
      } catch (error) {
        request.log.warn({ err: error, storageKey: file.storageKey }, 'failed to delete upload');
      }
    }

    if (request.sessionToken) {
      await revokeSessionByToken(request.sessionToken);
    }
    clearSessionCookie(reply);
    // The organization-scoped audit rows were removed by the cascade; keep a
    // minimal, non-org record that the deletion happened.
    await recordAudit({
      organizationId: null,
      actorUserId: auth.user.id,
      action: 'organization.account_delete',
      entityType: 'organization',
      entityId: organization.id,
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true };
  });
}
