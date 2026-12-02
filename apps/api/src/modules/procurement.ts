import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, isNull, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  CreatePurchaseOrderSchema,
  PO_STATUSES,
  PayPayablesSchema,
  ReceivePurchaseOrderSchema,
  expiryRisk,
  percentOf,
  suggestReorder,
  type PurchaseOrderStatus,
} from '@bossai/shared';
import { db } from '../db/client';
import {
  goodsReceipts,
  payables,
  purchaseOrderLines,
  purchaseOrders,
  skus,
  suppliers,
} from '../db/schema';
import { assertStoreAccess, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { addDays, todayInZone } from '../lib/dates';
import { recordAudit } from '../services/audit';

const StoreParamSchema = z.object({ storeId: z.uuid() });
const PurchaseOrderParamSchema = z.object({ poId: z.uuid() });
const PurchaseOrderQuerySchema = z.object({ status: z.enum(PO_STATUSES).optional() });
const PayableQuerySchema = z.object({
  status: z.enum(['unpaid', 'paid', 'all']).default('all'),
});

const OPEN_PO_STATUSES: PurchaseOrderStatus[] = ['sent', 'partially_received'];
const FORECAST_LEAD_TIME_DAYS = 3;

type PurchaseOrderRow = typeof purchaseOrders.$inferSelect;
type PurchaseOrderLineRow = typeof purchaseOrderLines.$inferSelect;
type PayableRow = typeof payables.$inferSelect;

interface LineWithSku {
  line: PurchaseOrderLineRow;
  skuName: string;
}

function serializePurchaseOrder(
  po: PurchaseOrderRow,
  supplierName: string,
  lines: LineWithSku[],
) {
  return {
    id: po.id,
    number: po.number,
    storeId: po.storeId,
    supplierId: po.supplierId,
    supplierName,
    status: po.status,
    orderedAt: po.orderedAt?.toISOString() ?? null,
    expectedAt: po.expectedAt ?? null,
    subtotalCents: po.subtotalCents,
    taxCents: po.taxCents,
    totalCents: po.totalCents,
    lines: lines.map(({ line, skuName }) => ({
      id: line.id,
      skuId: line.skuId,
      skuName,
      qty: line.qty,
      unit: line.unit,
      unitCostCents: line.unitCostCents,
      receivedQty: line.receivedQty,
    })),
  };
}

function serializePayable(row: PayableRow, supplierName: string) {
  return {
    id: row.id,
    storeId: row.storeId,
    supplierId: row.supplierId,
    supplierName,
    purchaseOrderId: row.purchaseOrderId,
    amountCents: row.amountCents,
    dueDate: row.dueDate,
    paidAt: row.paidAt?.toISOString() ?? null,
    earlyDiscountCents: row.earlyDiscountCents,
  };
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const candidate = current as { code?: string; cause?: unknown };
    if (candidate.code === '23505') return true;
    current = candidate.cause;
  }
  return false;
}

function formatPurchaseOrderNumber(day: string, sequence: number): string {
  return `PO-${day}-${String(sequence).padStart(4, '0')}`;
}

async function loadPurchaseOrder(poId: string, organizationId: string) {
  const [row] = await db
    .select({ po: purchaseOrders, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(
      and(eq(purchaseOrders.id, poId), eq(purchaseOrders.organizationId, organizationId)),
    )
    .limit(1);
  if (!row) throw Errors.notFound('采购单不存在');
  const lines = await db
    .select({ line: purchaseOrderLines, skuName: skus.name })
    .from(purchaseOrderLines)
    .innerJoin(skus, eq(skus.id, purchaseOrderLines.skuId))
    .where(eq(purchaseOrderLines.purchaseOrderId, poId));
  return serializePurchaseOrder(row.po, row.supplierName, lines);
}

export async function registerProcurementRoutes(app: FastifyInstance): Promise<void> {
  // `POST /purchase-orders/:poId/send` has no body. Tolerate an empty JSON body
  // so the parser does not reject the request before the handler runs.
  app.addHook('onRequest', async (request) => {
    const contentType = request.headers['content-type'];
    const contentLength = request.headers['content-length'];
    const hasChunkedBody = request.headers['transfer-encoding'] !== undefined;
    const hasBody = contentLength !== undefined && contentLength !== '0';
    if (
      contentType?.includes('application/json') &&
      !hasBody &&
      !hasChunkedBody &&
      request.method !== 'GET' &&
      request.method !== 'HEAD'
    ) {
      delete request.headers['content-type'];
    }
  });

  app.get('/stores/:storeId/purchase-orders', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const { status } = parseInput(PurchaseOrderQuerySchema, request.query);
    const organizationId = auth.activeOrg.organizationId;

    const rows = await db
      .select({ po: purchaseOrders, supplierName: suppliers.name })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(
        and(
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.storeId, storeId),
          status ? eq(purchaseOrders.status, status) : undefined,
        ),
      )
      .orderBy(desc(purchaseOrders.createdAt));

    const poIds = rows.map((row) => row.po.id);
    const lineRows =
      poIds.length === 0
        ? []
        : await db
            .select({ line: purchaseOrderLines, skuName: skus.name })
            .from(purchaseOrderLines)
            .innerJoin(skus, eq(skus.id, purchaseOrderLines.skuId))
            .where(inArray(purchaseOrderLines.purchaseOrderId, poIds));

    const linesByPo = new Map<string, LineWithSku[]>();
    for (const row of lineRows) {
      const bucket = linesByPo.get(row.line.purchaseOrderId) ?? [];
      bucket.push(row);
      linesByPo.set(row.line.purchaseOrderId, bucket);
    }

    return {
      purchaseOrders: rows.map((row) =>
        serializePurchaseOrder(row.po, row.supplierName, linesByPo.get(row.po.id) ?? []),
      ),
    };
  });

  app.post('/stores/:storeId/purchase-orders', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const organizationId = auth.activeOrg.organizationId;
    const input = parseInput(CreatePurchaseOrderSchema.omit({ storeId: true }), request.body);

    const [supplier] = await db
      .select()
      .from(suppliers)
      .where(
        and(
          eq(suppliers.id, input.supplierId),
          eq(suppliers.organizationId, organizationId),
          eq(suppliers.active, true),
        ),
      )
      .limit(1);
    if (!supplier) throw Errors.notFound('供应商不存在');

    const skuIds = [...new Set(input.lines.map((line) => line.skuId))];
    const skuRows = await db
      .select()
      .from(skus)
      .where(
        and(
          eq(skus.organizationId, organizationId),
          eq(skus.storeId, storeId),
          eq(skus.active, true),
          inArray(skus.id, skuIds),
        ),
      );
    if (skuRows.length !== skuIds.length) {
      throw Errors.notFound('部分商品不存在或不属于该门店');
    }
    const skuById = new Map(skuRows.map((row) => [row.id, row]));

    const subtotalCents = input.lines.reduce(
      (sum, line) => sum + Math.round(line.qty * line.unitCostCents),
      0,
    );
    const taxCents = percentOf(subtotalCents, input.taxRatePct);
    const totalCents = subtotalCents + taxCents;
    const day = todayInZone(store.timezone).replace(/-/g, '');
    const prefix = `PO-${day}-`;

    let created:
      | { po: PurchaseOrderRow; lines: PurchaseOrderLineRow[]; supplierName: string }
      | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await db.transaction(async (tx) => {
          const existing = await tx
            .select({ number: purchaseOrders.number })
            .from(purchaseOrders)
            .where(
              and(
                eq(purchaseOrders.organizationId, organizationId),
                like(purchaseOrders.number, `${prefix}%`),
              ),
            );
          let highest = 0;
          for (const row of existing) {
            const match = /-(\d+)$/.exec(row.number);
            if (match) highest = Math.max(highest, Number(match[1]));
          }
          const [po] = await tx
            .insert(purchaseOrders)
            .values({
              organizationId,
              storeId,
              supplierId: input.supplierId,
              number: formatPurchaseOrderNumber(day, highest + 1),
              status: 'draft',
              expectedAt: input.expectedAt ?? null,
              subtotalCents,
              taxCents,
              totalCents,
              createdBy: auth.user.id,
            })
            .returning();
          if (!po) throw new Error('Failed to create purchase order');
          const lines = await tx
            .insert(purchaseOrderLines)
            .values(
              input.lines.map((line) => ({
                purchaseOrderId: po.id,
                skuId: line.skuId,
                qty: line.qty,
                unit: skuById.get(line.skuId)?.unit ?? 'unit',
                unitCostCents: line.unitCostCents,
                receivedQty: 0,
              })),
            )
            .returning();
          return { po, lines, supplierName: supplier.name };
        });
        break;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (attempt === 4) throw Errors.conflict('采购单号生成冲突，请稍后重试');
      }
    }
    if (!created) throw Errors.conflict('采购单号生成冲突，请稍后重试');

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'purchase_order.create',
      entityType: 'purchase_order',
      entityId: created.po.id,
      metadata: { storeId, number: created.po.number, totalCents },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({
      purchaseOrder: serializePurchaseOrder(
        created.po,
        created.supplierName,
        created.lines.map((line) => ({
          line,
          skuName: skuById.get(line.skuId)?.name ?? '',
        })),
      ),
    });
  });

  app.post('/purchase-orders/:poId/send', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { poId } = parseInput(PurchaseOrderParamSchema, request.params);
    const organizationId = auth.activeOrg.organizationId;
    const [po] = await db
      .select()
      .from(purchaseOrders)
      .where(
        and(eq(purchaseOrders.id, poId), eq(purchaseOrders.organizationId, organizationId)),
      )
      .limit(1);
    if (!po) throw Errors.notFound('采购单不存在');
    assertStoreAccess(auth, po.storeId);
    if (
      po.status === 'received' ||
      po.status === 'partially_received' ||
      po.status === 'cancelled'
    ) {
      throw Errors.conflict('采购单当前状态不允许发送');
    }

    const [updated] = await db
      .update(purchaseOrders)
      .set({
        status: 'sent',
        orderedAt: po.orderedAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(eq(purchaseOrders.id, po.id), eq(purchaseOrders.organizationId, organizationId)),
      )
      .returning();
    if (!updated) throw Errors.notFound('采购单不存在');

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'purchase_order.send',
      entityType: 'purchase_order',
      entityId: updated.id,
      metadata: { number: updated.number },
      ip: request.ip,
      requestId: request.id,
    });

    return { purchaseOrder: await loadPurchaseOrder(updated.id, organizationId) };
  });

  app.post('/purchase-orders/:poId/receive', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { poId } = parseInput(PurchaseOrderParamSchema, request.params);
    const organizationId = auth.activeOrg.organizationId;
    const input = parseInput(ReceivePurchaseOrderSchema, request.body);

    const result = await db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(eq(purchaseOrders.id, poId), eq(purchaseOrders.organizationId, organizationId)),
        )
        .limit(1)
        .for('update');
      if (!po) throw Errors.notFound('采购单不存在');
      const store = assertStoreAccess(auth, po.storeId);
      if (po.status === 'draft') throw Errors.conflict('请先发送采购单再收货');
      if (po.status === 'received') throw Errors.conflict('采购单已全部收货');
      if (po.status === 'cancelled') throw Errors.conflict('采购单已取消，不能收货');
      if (po.status !== 'sent' && po.status !== 'partially_received') {
        throw Errors.conflict('采购单当前状态不允许收货');
      }

      const lines = await tx
        .select()
        .from(purchaseOrderLines)
        .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
      const lineById = new Map(lines.map((line) => [line.id, line]));

      const seen = new Set<string>();
      for (const receivedLine of input.lines) {
        const target = lineById.get(receivedLine.lineId);
        if (!target) throw Errors.notFound('收货行不属于该采购单');
        if (seen.has(receivedLine.lineId)) throw Errors.badRequest('收货行重复');
        seen.add(receivedLine.lineId);
        if (target.receivedQty + receivedLine.receivedQty > target.qty + 1e-9) {
          throw Errors.conflict('收货数量超过订购数量');
        }
      }

      const [supplier] = await tx
        .select()
        .from(suppliers)
        .where(
          and(
            eq(suppliers.id, po.supplierId),
            eq(suppliers.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!supplier) throw Errors.notFound('供应商不存在');

      const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
      let varianceCents = 0;
      let receivedSubtotalCents = 0;

      for (const receivedLine of input.lines) {
        const target = lineById.get(receivedLine.lineId);
        if (!target) throw Errors.notFound('收货行不属于该采购单');
        const remaining = target.qty - target.receivedQty;
        varianceCents += Math.round(
          (receivedLine.receivedQty - remaining) * target.unitCostCents,
        );
        receivedSubtotalCents += Math.round(
          receivedLine.receivedQty * target.unitCostCents,
        );

        await tx
          .update(purchaseOrderLines)
          .set({ receivedQty: target.receivedQty + receivedLine.receivedQty })
          .where(eq(purchaseOrderLines.id, target.id));

        if (receivedLine.receivedQty > 0) {
          await tx
            .update(skus)
            .set({
              onHand: sql`${skus.onHand} + ${receivedLine.receivedQty}`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(skus.id, target.skuId),
                eq(skus.organizationId, organizationId),
                eq(skus.storeId, po.storeId),
              ),
            );
        }
      }

      const [receipt] = await tx
        .insert(goodsReceipts)
        .values({
          organizationId,
          purchaseOrderId: po.id,
          receivedAt,
          receivedBy: auth.user.id,
          lines: input.lines.map((line) => ({
            lineId: line.lineId,
            receivedQty: line.receivedQty,
            ...(line.note ? { note: line.note } : {}),
          })),
          varianceCents,
          photoFileId: input.photoFileId ?? null,
        })
        .returning();
      if (!receipt) throw new Error('Failed to create goods receipt');

      const taxShareCents =
        po.subtotalCents > 0
          ? Math.round(receivedSubtotalCents * (po.taxCents / po.subtotalCents))
          : 0;
      const payableAmountCents = receivedSubtotalCents + taxShareCents;
      const [payable] = await tx
        .insert(payables)
        .values({
          organizationId,
          storeId: po.storeId,
          supplierId: po.supplierId,
          purchaseOrderId: po.id,
          amountCents: payableAmountCents,
          dueDate: addDays(todayInZone(store.timezone), supplier.termsDays),
          earlyDiscountCents: percentOf(payableAmountCents, supplier.earlyPayDiscountPct),
        })
        .returning();
      if (!payable) throw new Error('Failed to create payable');

      const freshLines = await tx
        .select()
        .from(purchaseOrderLines)
        .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
      const allReceived = freshLines.every(
        (line) => line.receivedQty + 1e-9 >= line.qty,
      );
      const [updatedPo] = await tx
        .update(purchaseOrders)
        .set({
          status: allReceived ? 'received' : 'partially_received',
          updatedAt: new Date(),
        })
        .where(eq(purchaseOrders.id, po.id))
        .returning();
      if (!updatedPo) throw new Error('Failed to update purchase order');

      const skuNameRows = await tx
        .select({ id: skus.id, name: skus.name })
        .from(skus)
        .where(
          and(
            eq(skus.organizationId, organizationId),
            eq(skus.storeId, po.storeId),
            inArray(
              skus.id,
              freshLines.map((line) => line.skuId),
            ),
          ),
        );
      const skuNames = new Map(skuNameRows.map((row) => [row.id, row.name]));

      return {
        purchaseOrder: serializePurchaseOrder(
          updatedPo,
          supplier.name,
          freshLines.map((line) => ({
            line,
            skuName: skuNames.get(line.skuId) ?? '',
          })),
        ),
        receipt,
        supplierName: supplier.name,
        payable,
      };
    });

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'purchase_order.receive',
      entityType: 'purchase_order',
      entityId: result.purchaseOrder.id,
      metadata: {
        receiptId: result.receipt.id,
        payableId: result.payable.id,
        varianceCents: result.receipt.varianceCents,
        status: result.purchaseOrder.status,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return {
      purchaseOrder: result.purchaseOrder,
      receipt: {
        id: result.receipt.id,
        purchaseOrderId: result.receipt.purchaseOrderId,
        receivedAt: result.receipt.receivedAt.toISOString(),
        receivedBy: result.receipt.receivedBy ?? null,
        lines: result.receipt.lines,
        varianceCents: result.receipt.varianceCents,
        photoFileId: result.receipt.photoFileId ?? null,
      },
      payable: serializePayable(result.payable, result.supplierName),
    };
  });

  app.get('/stores/:storeId/payables', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const { status } = parseInput(PayableQuerySchema, request.query);
    const rows = await db
      .select({ payable: payables, supplierName: suppliers.name })
      .from(payables)
      .innerJoin(suppliers, eq(suppliers.id, payables.supplierId))
      .where(
        and(
          eq(payables.organizationId, auth.activeOrg.organizationId),
          eq(payables.storeId, storeId),
          status === 'unpaid'
            ? isNull(payables.paidAt)
            : status === 'paid'
              ? sql`${payables.paidAt} is not null`
              : undefined,
        ),
      )
      .orderBy(payables.dueDate);
    return {
      payables: rows.map((row) => serializePayable(row.payable, row.supplierName)),
    };
  });

  app.post('/payables/pay', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const organizationId = auth.activeOrg.organizationId;
    const input = parseInput(PayPayablesSchema, request.body);
    const uniqueIds = [...new Set(input.payableIds)];

    const paid = await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(payables)
        .where(
          and(
            eq(payables.organizationId, organizationId),
            inArray(payables.id, uniqueIds),
          ),
        )
        .for('update');
      if (rows.length !== uniqueIds.length) {
        throw Errors.notFound('应付账款不存在或无权访问');
      }
      for (const row of rows) {
        assertStoreAccess(auth, row.storeId);
      }
      const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
      const updated = await tx
        .update(payables)
        .set({ paidAt, paymentMethod: input.method })
        .where(
          and(
            eq(payables.organizationId, organizationId),
            inArray(payables.id, uniqueIds),
            isNull(payables.paidAt),
          ),
        )
        .returning({ id: payables.id });
      return updated.length;
    });

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'payables.pay',
      entityType: 'payable',
      entityId: uniqueIds.join(','),
      metadata: { payableIds: uniqueIds, paid, method: input.method },
      ip: request.ip,
      requestId: request.id,
    });

    return { paid };
  });

  app.get('/stores/:storeId/procurement/forecast', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const organizationId = auth.activeOrg.organizationId;
    const today = todayInZone(store.timezone);

    const skuRows = await db
      .select()
      .from(skus)
      .where(
        and(
          eq(skus.organizationId, organizationId),
          eq(skus.storeId, storeId),
          eq(skus.active, true),
        ),
      )
      .orderBy(skus.name);

    const incomingRows = await db
      .select({
        skuId: purchaseOrderLines.skuId,
        incoming: sql<number>`sum(${purchaseOrderLines.qty} - ${purchaseOrderLines.receivedQty})`,
      })
      .from(purchaseOrderLines)
      .innerJoin(
        purchaseOrders,
        eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId),
      )
      .where(
        and(
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.storeId, storeId),
          inArray(purchaseOrders.status, OPEN_PO_STATUSES),
        ),
      )
      .groupBy(purchaseOrderLines.skuId);
    const incomingBySku = new Map(
      incomingRows.map((row) => [row.skuId, Number(row.incoming) || 0]),
    );

    const forecast = skuRows.map((sku) => {
      const reorder = suggestReorder({
        onHand: sku.onHand,
        incoming: incomingBySku.get(sku.id) ?? 0,
        safetyStock: sku.safetyStock,
        dailyForecast: sku.dailyUsage,
        leadTimeDays: FORECAST_LEAD_TIME_DAYS,
      });
      const risk = expiryRisk(sku.expiryDate, today, sku.onHand, sku.dailyUsage);
      return {
        skuId: sku.id,
        name: sku.name,
        unit: sku.unit,
        onHand: sku.onHand,
        safetyStock: sku.safetyStock,
        dailyForecast: sku.dailyUsage,
        projectedDaysOfCover: Number.isFinite(reorder.projectedDaysOfCover)
          ? reorder.projectedDaysOfCover
          : null,
        needsReorder: reorder.needsReorder,
        suggestedQuantity: reorder.suggestedQuantity,
        reason: reorder.reason,
        expiry: {
          level: risk.level,
          daysLeft: Number.isFinite(risk.daysLeft) ? risk.daysLeft : null,
          message: risk.message,
        },
      };
    });

    forecast.sort((a, b) => {
      if (a.needsReorder !== b.needsReorder) return a.needsReorder ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-Hans-CN');
    });

    return { forecast };
  });
}
