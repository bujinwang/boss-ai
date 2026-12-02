import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { CreateSupplierSchema } from '@bossai/shared';
import { db } from '../db/client';
import { suppliers } from '../db/schema';
import { requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

const SupplierParamSchema = z.object({ supplierId: z.uuid() });
const UpdateSupplierSchema = CreateSupplierSchema.partial();

type SupplierRow = typeof suppliers.$inferSelect;

function serializeSupplier(row: SupplierRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email ?? null,
    phone: row.phone ?? null,
    termsDays: row.termsDays,
    earlyPayDiscountPct: row.earlyPayDiscountPct,
  };
}

export async function registerSupplierRoutes(app: FastifyInstance): Promise<void> {
  // Tolerate empty JSON bodies on DELETE/POST requests (e.g. soft deletes sent
  // with a JSON content type but no payload).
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

  app.get('/suppliers', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const rows = await db
      .select()
      .from(suppliers)
      .where(
        and(
          eq(suppliers.organizationId, auth.activeOrg.organizationId),
          eq(suppliers.active, true),
        ),
      )
      .orderBy(suppliers.name);
    return { suppliers: rows.map(serializeSupplier) };
  });

  app.post('/suppliers', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const input = parseInput(CreateSupplierSchema, request.body);
    const [row] = await db
      .insert(suppliers)
      .values({
        organizationId: auth.activeOrg.organizationId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        termsDays: input.termsDays,
        earlyPayDiscountPct: input.earlyPayDiscountPct,
      })
      .returning();
    if (!row) throw new Error('Failed to create supplier');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'supplier.create',
      entityType: 'supplier',
      entityId: row.id,
      metadata: { name: row.name },
      ip: request.ip,
      requestId: request.id,
    });
    return reply.code(201).send({ supplier: serializeSupplier(row) });
  });

  app.patch('/suppliers/:supplierId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { supplierId } = parseInput(SupplierParamSchema, request.params);
    const input = parseInput(UpdateSupplierSchema, request.body);
    const patch: Partial<typeof suppliers.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.email !== undefined) patch.email = input.email;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.termsDays !== undefined) patch.termsDays = input.termsDays;
    if (input.earlyPayDiscountPct !== undefined) {
      patch.earlyPayDiscountPct = input.earlyPayDiscountPct;
    }
    const [row] = await db
      .update(suppliers)
      .set(patch)
      .where(
        and(
          eq(suppliers.id, supplierId),
          eq(suppliers.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .returning();
    if (!row) throw Errors.notFound('供应商不存在');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'supplier.update',
      entityType: 'supplier',
      entityId: row.id,
      metadata: { name: row.name, termsDays: row.termsDays },
      ip: request.ip,
      requestId: request.id,
    });
    return { supplier: serializeSupplier(row) };
  });

  app.delete('/suppliers/:supplierId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { supplierId } = parseInput(SupplierParamSchema, request.params);
    const [row] = await db
      .update(suppliers)
      .set({ active: false, updatedAt: new Date() })
      .where(
        and(
          eq(suppliers.id, supplierId),
          eq(suppliers.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .returning({ id: suppliers.id });
    if (!row) throw Errors.notFound('供应商不存在');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'supplier.delete',
      entityType: 'supplier',
      entityId: row.id,
      metadata: {},
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });
}
