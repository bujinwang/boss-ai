import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  CreateInventoryCountSchema,
  CreateSkuSchema,
  UpdateSkuSchema,
  expiryRisk,
} from '@bossai/shared';
import { db } from '../db/client';
import { inventoryCounts, skus } from '../db/schema';
import { assertStoreAccess, requireAuth, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { todayInZone } from '../lib/dates';
import { recordAudit } from '../services/audit';

const StoreParamSchema = z.object({ storeId: z.uuid() });
const SkuParamSchema = z.object({ storeId: z.uuid(), skuId: z.uuid() });
const CountQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

type SkuRow = typeof skus.$inferSelect;

function serializeSku(row: SkuRow) {
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    category: row.category,
    unit: row.unit,
    onHand: row.onHand,
    safetyStock: row.safetyStock,
    unitCostCents: row.unitCostCents,
    dailyUsage: row.dailyUsage,
    expiryDate: row.expiryDate ?? null,
    active: row.active,
  };
}

interface Alert {
  severity: 'info' | 'warning' | 'danger';
  code: string;
  title: string;
  detail: string;
  skuId?: string;
}

export async function registerInventoryRoutes(app: FastifyInstance): Promise<void> {
  // Ask Fastify to skip JSON parsing when a body-bearing request has no payload.
  // Without this a DELETE/POST with `content-type: application/json` and an empty
  // body fails in the parser before the route can return a meaningful response.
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

  app.get('/stores/:storeId/skus', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const rows = await db
      .select()
      .from(skus)
      .where(
        and(
          eq(skus.organizationId, auth.activeOrg.organizationId),
          eq(skus.storeId, storeId),
          eq(skus.active, true),
        ),
      )
      .orderBy(skus.name);
    return { skus: rows.map(serializeSku) };
  });

  app.post('/stores/:storeId/skus', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreateSkuSchema.omit({ storeId: true }), request.body);
    const [row] = await db
      .insert(skus)
      .values({
        organizationId: auth.activeOrg.organizationId,
        storeId,
        name: input.name,
        category: input.category,
        unit: input.unit,
        onHand: input.onHand,
        safetyStock: input.safetyStock,
        unitCostCents: input.unitCostCents,
        dailyUsage: input.dailyUsage,
        expiryDate: input.expiryDate ?? null,
      })
      .returning();
    if (!row) throw new Error('Failed to create SKU');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'sku.create',
      entityType: 'sku',
      entityId: row.id,
      metadata: { storeId, name: row.name },
      ip: request.ip,
      requestId: request.id,
    });
    return reply.code(201).send({ sku: serializeSku(row) });
  });

  app.patch('/stores/:storeId/skus/:skuId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId, skuId } = parseInput(SkuParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(UpdateSkuSchema, request.body);
    const patch: Partial<typeof skus.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.category !== undefined) patch.category = input.category;
    if (input.unit !== undefined) patch.unit = input.unit;
    if (input.onHand !== undefined) patch.onHand = input.onHand;
    if (input.safetyStock !== undefined) patch.safetyStock = input.safetyStock;
    if (input.unitCostCents !== undefined) patch.unitCostCents = input.unitCostCents;
    if (input.dailyUsage !== undefined) patch.dailyUsage = input.dailyUsage;
    if (input.expiryDate !== undefined) patch.expiryDate = input.expiryDate;
    const [row] = await db
      .update(skus)
      .set(patch)
      .where(
        and(
          eq(skus.id, skuId),
          eq(skus.organizationId, auth.activeOrg.organizationId),
          eq(skus.storeId, storeId),
        ),
      )
      .returning();
    if (!row) throw Errors.notFound('商品不存在');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'sku.update',
      entityType: 'sku',
      entityId: row.id,
      metadata: { storeId, ...patch, updatedAt: undefined },
      ip: request.ip,
      requestId: request.id,
    });
    return { sku: serializeSku(row) };
  });

  app.delete('/stores/:storeId/skus/:skuId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId, skuId } = parseInput(SkuParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const [row] = await db
      .update(skus)
      .set({ active: false, updatedAt: new Date() })
      .where(
        and(
          eq(skus.id, skuId),
          eq(skus.organizationId, auth.activeOrg.organizationId),
          eq(skus.storeId, storeId),
        ),
      )
      .returning({ id: skus.id });
    if (!row) throw Errors.notFound('商品不存在');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'sku.delete',
      entityType: 'sku',
      entityId: row.id,
      metadata: { storeId },
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });

  app.post('/stores/:storeId/inventory-counts', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreateInventoryCountSchema.omit({ storeId: true }), request.body);
    const organizationId = auth.activeOrg.organizationId;

    const result = await db.transaction(async (tx) => {
      const skuIds = [...new Set(input.lines.map((line) => line.skuId))];
      const rows = await tx
        .select()
        .from(skus)
        .where(
          and(
            eq(skus.organizationId, organizationId),
            eq(skus.storeId, storeId),
            inArray(skus.id, skuIds),
          ),
        );
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const skuId of skuIds) {
        if (!byId.has(skuId)) {
          throw Errors.notFound(`商品 ${skuId} 不存在或不属于该门店`);
        }
      }

      const countedAt = input.countedAt ? new Date(input.countedAt) : new Date();
      const [countRow] = await tx
        .insert(inventoryCounts)
        .values({
          organizationId,
          storeId,
          countedAt,
          countedBy: auth.user.id,
          lines: input.lines.map((line) => ({
            skuId: line.skuId,
            countedQty: line.countedQty,
            ...(line.note ? { note: line.note } : {}),
          })),
        })
        .returning();
      if (!countRow) throw new Error('Failed to create inventory count');

      const enrichedLines = [];
      const variances = [];
      for (const line of input.lines) {
        const sku = byId.get(line.skuId);
        if (!sku) throw Errors.notFound(`商品 ${line.skuId} 不存在或不属于该门店`);
        const expectedQty = sku.onHand;
        const varianceQty = line.countedQty - expectedQty;
        enrichedLines.push({
          skuId: line.skuId,
          countedQty: line.countedQty,
          ...(line.note ? { note: line.note } : {}),
          skuName: sku.name,
          expectedQty,
          varianceQty,
        });
        variances.push({
          skuId: line.skuId,
          skuName: sku.name,
          previousQty: expectedQty,
          countedQty: line.countedQty,
          varianceQty,
        });
        await tx
          .update(skus)
          .set({ onHand: line.countedQty, updatedAt: new Date() })
          .where(
            and(
              eq(skus.id, line.skuId),
              eq(skus.organizationId, organizationId),
              eq(skus.storeId, storeId),
            ),
          );
      }

      return {
        count: {
          id: countRow.id,
          storeId: countRow.storeId,
          countedAt: countRow.countedAt.toISOString(),
          countedBy: countRow.countedBy ?? auth.user.id,
          lines: enrichedLines,
        },
        variances,
      };
    });

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'inventory_count.create',
      entityType: 'inventory_count',
      entityId: result.count.id,
      metadata: { storeId, lineCount: input.lines.length },
      ip: request.ip,
      requestId: request.id,
    });
    return reply.code(201).send(result);
  });

  app.get('/stores/:storeId/inventory-counts', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    assertStoreAccess(auth, storeId);
    const { limit } = parseInput(CountQuerySchema, request.query);
    const rows = await db
      .select()
      .from(inventoryCounts)
      .where(
        and(
          eq(inventoryCounts.organizationId, auth.activeOrg.organizationId),
          eq(inventoryCounts.storeId, storeId),
        ),
      )
      .orderBy(desc(inventoryCounts.countedAt))
      .limit(limit);
    return {
      counts: rows.map((row) => ({
        id: row.id,
        storeId: row.storeId,
        countedAt: row.countedAt.toISOString(),
        countedBy: row.countedBy ?? '',
        lines: row.lines,
        note: row.note,
      })),
    };
  });

  app.get('/stores/:storeId/inventory/alerts', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const today = todayInZone(store.timezone);
    const rows = await db
      .select()
      .from(skus)
      .where(
        and(
          eq(skus.organizationId, auth.activeOrg.organizationId),
          eq(skus.storeId, storeId),
          eq(skus.active, true),
        ),
      )
      .orderBy(skus.name);

    const alerts: Alert[] = [];
    for (const sku of rows) {
      if (sku.onHand <= 0) {
        alerts.push({
          severity: 'danger',
          code: 'out_of_stock',
          title: `${sku.name} 已缺货`,
          detail: `当前库存 0 ${sku.unit}，请立即补货`,
          skuId: sku.id,
        });
      } else if (sku.onHand <= sku.safetyStock) {
        alerts.push({
          severity: 'warning',
          code: 'low_stock',
          title: `${sku.name} 库存偏低`,
          detail: `当前 ${sku.onHand} ${sku.unit}，低于安全库存 ${sku.safetyStock} ${sku.unit}`,
          skuId: sku.id,
        });
      }

      const risk = expiryRisk(sku.expiryDate, today, sku.onHand, sku.dailyUsage);
      if (risk.level !== 'ok') {
        alerts.push({
          severity: risk.level === 'critical' ? 'danger' : 'warning',
          code: risk.level === 'critical' ? 'expiry_critical' : 'expiry_watch',
          title: `${sku.name} 临期`,
          detail: risk.message,
          skuId: sku.id,
        });
      }
    }

    return { alerts };
  });
}
