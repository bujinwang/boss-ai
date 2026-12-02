import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, lte, sum } from 'drizzle-orm';
import { z } from 'zod';
import {
  CHANNEL_LABELS,
  CorrectVarianceSchema,
  IsoDateSchema,
  NonNegativeMoneySchema,
  ReconcileDaySchema,
  SALES_CHANNELS,
  prepareDailyClose,
  reconcileSettlements,
  type ChannelSettlement,
  type Reconciliation,
} from '@bossai/shared';
import { db } from '../db/client';
import { dailySales, reconciliationItems, reconciliations } from '../db/schema';
import { assertStoreAccess, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import { resolveRange } from './sales';

const StoreParamsSchema = z.object({ storeId: z.uuid() });
const DateParamsSchema = z.object({ storeId: z.uuid(), date: IsoDateSchema });
const ItemParamsSchema = z.object({
  id: z.uuid(),
  channel: z.enum(SALES_CHANNELS),
});
const IdParamsSchema = z.object({ id: z.uuid() });

const CloseBodySchema = z.object({
  countedCashCents: NonNegativeMoneySchema.optional(),
  note: z.string().trim().max(500).optional(),
});

type ReconciliationRow = typeof reconciliations.$inferSelect;
type ReconciliationItemRow = typeof reconciliationItems.$inferSelect;

const CHANNEL_ORDER = new Map(SALES_CHANNELS.map((channel, index) => [channel, index]));

function serializeReconciliation(
  row: ReconciliationRow,
  items: ReconciliationItemRow[],
): Reconciliation {
  return {
    id: row.id,
    storeId: row.storeId,
    date: row.date,
    expectedCents: row.expectedCents,
    feesCents: row.feesCents,
    expectedNetCents: row.expectedNetCents,
    receivedCents: row.receivedCents,
    varianceCents: row.varianceCents,
    unexplainedCents: row.unexplainedCents,
    status: row.status,
    closedAt: row.closedAt?.toISOString() ?? null,
    channels: [...items]
      .sort(
        (a, b) =>
          (CHANNEL_ORDER.get(a.channel) ?? 0) - (CHANNEL_ORDER.get(b.channel) ?? 0),
      )
      .map((item) => ({
        channel: item.channel,
        label: CHANNEL_LABELS[item.channel],
        expectedCents: item.expectedCents,
        actualCents: item.actualCents,
        feeCents: item.feeCents,
        varianceCents: item.varianceCents,
        kind: item.kind,
        attributed: item.attributed,
        note: item.note ?? '',
      })),
  };
}

function settlementFromItem(item: ReconciliationItemRow): ChannelSettlement {
  return {
    channel: item.channel,
    expectedCents: item.expectedCents,
    actualCents: item.actualCents,
    feeCents: item.feeCents,
    note: item.note ?? '',
  };
}

async function loadItems(
  reconciliationId: string,
): Promise<ReconciliationItemRow[]> {
  return db
    .select()
    .from(reconciliationItems)
    .where(eq(reconciliationItems.reconciliationId, reconciliationId));
}

export async function registerReconciliationRoutes(app: FastifyInstance): Promise<void> {
  app.post('/stores/:storeId/reconciliations', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const { date } = parseInput(ReconcileDaySchema.omit({ storeId: true }), request.body);
    const organizationId = auth.activeOrg.organizationId;

    const aggregates = await db
      .select({
        channel: dailySales.channel,
        grossCents: sum(dailySales.grossCents),
        feesCents: sum(dailySales.feesCents),
        netCents: sum(dailySales.netCents),
      })
      .from(dailySales)
      .where(
        and(
          eq(dailySales.organizationId, organizationId),
          eq(dailySales.storeId, storeId),
          eq(dailySales.date, date),
        ),
      )
      .groupBy(dailySales.channel);

    const settlements: ChannelSettlement[] = aggregates.map((row) => ({
      channel: row.channel,
      expectedCents: Number(row.grossCents ?? 0),
      actualCents: Number(row.netCents ?? 0),
      feeCents: Number(row.feesCents ?? 0),
    }));

    const result = reconcileSettlements(settlements);

    const reconciliation = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ status: reconciliations.status })
        .from(reconciliations)
        .where(
          and(
            eq(reconciliations.organizationId, organizationId),
            eq(reconciliations.storeId, storeId),
            eq(reconciliations.date, date),
          ),
        )
        .limit(1);
      if (existing?.status === 'closed') {
        throw Errors.conflict('该日已关账，不能重新计算；如需修改请由老板重新开启');
      }

      const [row] = await tx
        .insert(reconciliations)
        .values({
          organizationId,
          storeId,
          date,
          expectedCents: result.expectedCents,
          feesCents: result.feesCents,
          expectedNetCents: result.expectedNetCents,
          receivedCents: result.receivedCents,
          varianceCents: result.varianceCents,
          unexplainedCents: result.unexplainedCents,
          status: 'open',
        })
        .onConflictDoUpdate({
          target: [reconciliations.storeId, reconciliations.date],
          set: {
            expectedCents: result.expectedCents,
            feesCents: result.feesCents,
            expectedNetCents: result.expectedNetCents,
            receivedCents: result.receivedCents,
            varianceCents: result.varianceCents,
            unexplainedCents: result.unexplainedCents,
            status: 'open',
            countedCashCents: null,
            closedAt: null,
            closedBy: null,
            updatedAt: new Date(),
          },
        })
        .returning();
      if (!row) throw new Error('Failed to upsert reconciliation');

      await tx
        .delete(reconciliationItems)
        .where(eq(reconciliationItems.reconciliationId, row.id));
      if (result.channels.length > 0) {
        await tx.insert(reconciliationItems).values(
          result.channels.map((channel) => ({
            reconciliationId: row.id,
            channel: channel.channel,
            expectedCents: channel.expectedCents,
            actualCents: channel.actualCents,
            feeCents: channel.feeCents,
            varianceCents: channel.varianceCents,
            kind: channel.kind,
            attributed: channel.attributed,
            note: channel.note || null,
          })),
        );
      }
      return row;
    });

    const items = await loadItems(reconciliation.id);

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'reconciliation.create',
      entityType: 'reconciliation',
      entityId: reconciliation.id,
      metadata: { storeId, date, channels: items.length },
      ip: request.ip,
      requestId: request.id,
    });

    return { reconciliation: serializeReconciliation(reconciliation, items) };
  });

  app.get('/stores/:storeId/reconciliations', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const { from, to } = resolveRange(request.query, 'month', store.timezone);
    const organizationId = auth.activeOrg.organizationId;

    const rows = await db
      .select()
      .from(reconciliations)
      .where(
        and(
          eq(reconciliations.organizationId, organizationId),
          eq(reconciliations.storeId, storeId),
          gte(reconciliations.date, from),
          lte(reconciliations.date, to),
        ),
      )
      .orderBy(asc(reconciliations.date));

    const ids = rows.map((row) => row.id);
    const items =
      ids.length > 0
        ? await db
            .select()
            .from(reconciliationItems)
            .where(inArray(reconciliationItems.reconciliationId, ids))
        : [];
    const byReconciliation = new Map<string, ReconciliationItemRow[]>();
    for (const item of items) {
      const bucket = byReconciliation.get(item.reconciliationId);
      if (bucket) bucket.push(item);
      else byReconciliation.set(item.reconciliationId, [item]);
    }

    return {
      reconciliations: rows.map((row) =>
        serializeReconciliation(row, byReconciliation.get(row.id) ?? []),
      ),
    };
  });

  app.get('/stores/:storeId/reconciliations/:date', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId, date } = parseInput(DateParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const [row] = await db
      .select()
      .from(reconciliations)
      .where(
        and(
          eq(reconciliations.organizationId, auth.activeOrg.organizationId),
          eq(reconciliations.storeId, storeId),
          eq(reconciliations.date, date),
        ),
      )
      .limit(1);
    if (!row) throw Errors.notFound('该日期的对账记录不存在');
    const items = await loadItems(row.id);
    return { reconciliation: serializeReconciliation(row, items) };
  });

  app.patch('/reconciliations/:id/items/:channel', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { id, channel } = parseInput(ItemParamsSchema, request.params);
    const body = parseInput(CorrectVarianceSchema, request.body);
    if (body.channel !== channel) {
      throw Errors.badRequest('路径与请求体中的渠道不一致');
    }
    const organizationId = auth.activeOrg.organizationId;

    const [reconciliation] = await db
      .select()
      .from(reconciliations)
      .where(
        and(
          eq(reconciliations.id, id),
          eq(reconciliations.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!reconciliation) throw Errors.notFound('对账记录不存在');
    assertStoreAccess(auth, reconciliation.storeId);
    if (reconciliation.status === 'closed') {
      throw Errors.conflict('已关账的对账记录不能修改');
    }

    const existingItems = await loadItems(id);
    const target = existingItems.find((item) => item.channel === channel);
    if (!target) throw Errors.notFound('该渠道的对账明细不存在');

    const settlements: ChannelSettlement[] = existingItems.map((item) => ({
      channel: item.channel,
      expectedCents: item.expectedCents,
      actualCents: item.channel === channel ? body.correctedActualCents : item.actualCents,
      feeCents: item.feeCents,
      note: item.channel === channel ? body.reason : (item.note ?? ''),
    }));
    const result = reconcileSettlements(settlements);
    const resultByChannel = new Map(result.channels.map((entry) => [entry.channel, entry]));

    const updated = await db.transaction(async (tx) => {
      const updatedItems: ReconciliationItemRow[] = [];
      for (const item of existingItems) {
        const next = resultByChannel.get(item.channel);
        if (!next) continue;
        const [row] = await tx
          .update(reconciliationItems)
          .set({
            expectedCents: next.expectedCents,
            actualCents: next.actualCents,
            feeCents: next.feeCents,
            varianceCents: next.varianceCents,
            kind: next.kind,
            attributed: next.attributed,
            note: item.channel === channel ? body.reason : item.note,
            updatedAt: new Date(),
          })
          .where(eq(reconciliationItems.id, item.id))
          .returning();
        if (row) updatedItems.push(row);
      }

      const [row] = await tx
        .update(reconciliations)
        .set({
          expectedCents: result.expectedCents,
          feesCents: result.feesCents,
          expectedNetCents: result.expectedNetCents,
          receivedCents: result.receivedCents,
          varianceCents: result.varianceCents,
          unexplainedCents: result.unexplainedCents,
          updatedAt: new Date(),
        })
        .where(and(eq(reconciliations.id, id), eq(reconciliations.status, 'open')))
        .returning();
      if (!row) throw Errors.conflict('对账记录已关账，不能修改');
      return { row, items: updatedItems };
    });

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'reconciliation.correct',
      entityType: 'reconciliation_item',
      entityId: target.id,
      metadata: {
        reconciliationId: id,
        channel,
        correctedActualCents: body.correctedActualCents,
        reason: body.reason,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return {
      reconciliation: serializeReconciliation(updated.row, updated.items),
    };
  });

  app.post('/reconciliations/:id/close', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { id } = parseInput(IdParamsSchema, request.params);
    const body = parseInput(CloseBodySchema, request.body);
    const organizationId = auth.activeOrg.organizationId;

    const [reconciliation] = await db
      .select()
      .from(reconciliations)
      .where(
        and(
          eq(reconciliations.id, id),
          eq(reconciliations.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!reconciliation) throw Errors.notFound('对账记录不存在');
    assertStoreAccess(auth, reconciliation.storeId);
    if (reconciliation.status === 'closed') {
      throw Errors.conflict('该日已经关账');
    }

    const items = await loadItems(id);
    const close = prepareDailyClose({
      rows: items.map(settlementFromItem),
      countedCashCents: body.countedCashCents,
    });

    if (!close.canClose) {
      throw Errors.conflict('对账未通过，无法关账', {
        blockers: close.blockers,
        unexplainedCents: close.unexplainedCents,
        cashDifferenceCents: close.cashDifferenceCents,
      });
    }

    const [updated] = await db
      .update(reconciliations)
      .set({
        expectedCents: close.expectedCents,
        feesCents: close.feesCents,
        expectedNetCents: close.expectedNetCents,
        receivedCents: close.receivedCents,
        varianceCents: close.varianceCents,
        unexplainedCents: close.unexplainedCents,
        status: 'closed',
        countedCashCents: body.countedCashCents ?? reconciliation.countedCashCents ?? null,
        note: body.note ?? reconciliation.note,
        closedAt: new Date(),
        closedBy: auth.user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(reconciliations.id, id), eq(reconciliations.status, 'open')))
      .returning();
    if (!updated) throw Errors.conflict('对账记录已关账');

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'reconciliation.close',
      entityType: 'reconciliation',
      entityId: id,
      metadata: {
        date: reconciliation.date,
        countedCashCents: body.countedCashCents ?? null,
        cashDifferenceCents: close.cashDifferenceCents,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return { reconciliation: serializeReconciliation(updated, items) };
  });
}
