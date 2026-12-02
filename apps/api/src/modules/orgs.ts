import type { FastifyInstance } from 'fastify';
import { and, count, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { CreateStoreSchema, ScheduleRuleSchema, UpdateStoreSchema } from '@bossai/shared';
import { db } from '../db/client';
import {
  memberships,
  organizations,
  scheduleRules,
  staff,
  stores,
  users,
} from '../db/schema';
import { requireAuth, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

const MemberUpdateSchema = z.object({
  role: z.enum(['owner', 'manager', 'staff']).optional(),
  storeId: z.uuid().nullable().optional(),
});

export async function registerOrgRoutes(app: FastifyInstance): Promise<void> {
  app.get('/organization', async (request) => {
    const auth = requireAuth(request);
    const orgId = auth.activeOrg.organizationId;
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    if (!org) throw Errors.notFound('组织不存在');
    const [{ value: storeCount }] = await db
      .select({ value: count() })
      .from(stores)
      .where(eq(stores.organizationId, orgId));
    return {
      id: org.id,
      name: org.name,
      plan: org.plan,
      trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
      subscriptionStatus: org.subscriptionStatus,
      storeCount: Number(storeCount),
      createdAt: org.createdAt.toISOString(),
    };
  });

  app.patch('/organization', async (request) => {
    const auth = requireRole(request, ['owner']);
    const body = parseInput(z.object({ name: z.string().trim().min(1).max(120) }), request.body);
    const [updated] = await db
      .update(organizations)
      .set({ name: body.name, updatedAt: new Date() })
      .where(eq(organizations.id, auth.activeOrg.organizationId))
      .returning();
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'org.update',
      entityType: 'organization',
      entityId: auth.activeOrg.organizationId,
      metadata: { name: body.name },
      ip: request.ip,
      requestId: request.id,
    });
    return { id: updated?.id, name: updated?.name };
  });

  app.get('/stores', async (request) => {
    const auth = requireAuth(request);
    const ids = auth.activeOrg.stores.map((s) => s.id);
    if (ids.length === 0) return { stores: [] };
    const rows = await db
      .select()
      .from(stores)
      .where(
        and(
          eq(stores.organizationId, auth.activeOrg.organizationId),
          inArray(stores.id, ids),
        ),
      );
    return {
      stores: rows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        name: row.name,
        shortName: row.shortName,
        city: row.city,
        address: row.addressLine1
          ? {
              line1: row.addressLine1,
              city: row.city,
              province: row.province,
              postalCode: row.postalCode ?? undefined,
              country: row.country,
            }
          : null,
        timezone: row.timezone,
        currency: 'CAD' as const,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  });

  app.post('/stores', async (request, reply) => {
    const auth = requireRole(request, ['owner']);
    const input = parseInput(CreateStoreSchema, request.body);
    const store = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(stores)
        .values({
          organizationId: auth.activeOrg.organizationId,
          name: input.name,
          shortName: input.shortName,
          city: input.address?.city ?? 'Edmonton',
          addressLine1: input.address?.line1,
          province: input.address?.province ?? 'AB',
          postalCode: input.address?.postalCode,
          country: input.address?.country ?? 'CA',
          timezone: input.timezone,
        })
        .returning();
      if (!row) throw new Error('Failed to create store');
      await tx.insert(scheduleRules).values({ storeId: row.id });
      return row;
    });
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'store.create',
      entityType: 'store',
      entityId: store.id,
      ip: request.ip,
      requestId: request.id,
    });
    return reply.code(201).send({
      store: {
        id: store.id,
        organizationId: store.organizationId,
        name: store.name,
        shortName: store.shortName,
        city: store.city,
        address: null,
        timezone: store.timezone,
        currency: 'CAD',
        createdAt: store.createdAt.toISOString(),
      },
    });
  });

  app.get('/stores/:storeId', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(z.object({ storeId: z.uuid() }), request.params);
    const store = auth.activeOrg.stores.find((s) => s.id === storeId);
    if (!store) throw Errors.forbidden('没有该门店的访问权限');
    const [row] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
    if (!row) throw Errors.notFound('门店不存在');
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      shortName: row.shortName,
      city: row.city,
      address: row.addressLine1
        ? {
            line1: row.addressLine1,
            city: row.city,
            province: row.province,
            postalCode: row.postalCode ?? undefined,
            country: row.country,
          }
        : null,
      timezone: row.timezone,
      currency: 'CAD',
      createdAt: row.createdAt.toISOString(),
    };
  });

  app.patch('/stores/:storeId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(z.object({ storeId: z.uuid() }), request.params);
    if (!auth.activeOrg.stores.some((s) => s.id === storeId)) {
      throw Errors.forbidden('没有该门店的访问权限');
    }
    const input = parseInput(UpdateStoreSchema, request.body);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.shortName !== undefined) patch.shortName = input.shortName;
    if (input.timezone !== undefined) patch.timezone = input.timezone;
    if (input.address) {
      patch.city = input.address.city;
      patch.addressLine1 = input.address.line1 ?? null;
      patch.province = input.address.province;
      patch.postalCode = input.address.postalCode ?? null;
      patch.country = input.address.country;
    }
    const [updated] = await db
      .update(stores)
      .set(patch)
      .where(and(eq(stores.id, storeId), eq(stores.organizationId, auth.activeOrg.organizationId)))
      .returning();
    if (!updated) throw Errors.notFound('门店不存在');
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'store.update',
      entityType: 'store',
      entityId: storeId,
      metadata: patch,
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });

  app.get('/stores/:storeId/schedule-rules', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(z.object({ storeId: z.uuid() }), request.params);
    if (!auth.activeOrg.stores.some((s) => s.id === storeId)) {
      throw Errors.forbidden('没有该门店的访问权限');
    }
    const [row] = await db
      .select()
      .from(scheduleRules)
      .where(eq(scheduleRules.storeId, storeId))
      .limit(1);
    if (!row) throw Errors.notFound('排班规则未配置');
    return {
      storeId: row.storeId,
      minRestHours: row.minRestHours,
      weeklyOvertimeHours: row.weeklyOvertimeHours,
      dailyOvertimeHours: row.dailyOvertimeHours,
      maxWeeklyHours: row.maxWeeklyHours,
      maxConsecutiveDays: row.maxConsecutiveDays,
      requiredCertifications: row.requiredCertifications,
      minorEarliestStart: row.minorEarliestStart,
      minorLatestEnd: row.minorLatestEnd,
    };
  });

  app.put('/stores/:storeId/schedule-rules', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(z.object({ storeId: z.uuid() }), request.params);
    if (!auth.activeOrg.stores.some((s) => s.id === storeId)) {
      throw Errors.forbidden('没有该门店的访问权限');
    }
    const input = parseInput(ScheduleRuleSchema.omit({ storeId: true }), request.body);
    await db
      .insert(scheduleRules)
      .values({
        storeId,
        minRestHours: input.minRestHours,
        weeklyOvertimeHours: input.weeklyOvertimeHours,
        dailyOvertimeHours: input.dailyOvertimeHours,
        maxWeeklyHours: input.maxWeeklyHours,
        maxConsecutiveDays: input.maxConsecutiveDays,
        requiredCertifications: input.requiredCertifications,
        minorEarliestStart: input.minorEarliestStart,
        minorLatestEnd: input.minorLatestEnd,
      })
      .onConflictDoUpdate({
        target: scheduleRules.storeId,
        set: {
          minRestHours: input.minRestHours,
          weeklyOvertimeHours: input.weeklyOvertimeHours,
          dailyOvertimeHours: input.dailyOvertimeHours,
          maxWeeklyHours: input.maxWeeklyHours,
          maxConsecutiveDays: input.maxConsecutiveDays,
          requiredCertifications: input.requiredCertifications,
          minorEarliestStart: input.minorEarliestStart,
          minorLatestEnd: input.minorLatestEnd,
          updatedAt: new Date(),
        },
      });
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'schedule_rules.update',
      entityType: 'store',
      entityId: storeId,
      metadata: input as unknown as Record<string, unknown>,
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });

  app.get('/members', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const orgId = auth.activeOrg.organizationId;
    const rows = await db
      .select({
        membershipId: memberships.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        storeId: memberships.storeId,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, orgId))
      .orderBy(memberships.createdAt);

    const visible =
      auth.activeOrg.role === 'owner'
        ? rows
        : rows.filter((r) => r.storeId === auth.activeOrg.storeId);
    return {
      members: visible.map((row) => ({
        id: row.membershipId,
        userId: row.userId,
        name: row.name,
        email: row.email,
        role: row.role,
        storeId: row.storeId,
        joinedAt: row.joinedAt.toISOString(),
      })),
    };
  });

  app.patch('/members/:membershipId', async (request) => {
    const auth = requireRole(request, ['owner']);
    const { membershipId } = parseInput(z.object({ membershipId: z.uuid() }), request.params);
    const input = parseInput(MemberUpdateSchema, request.body);
    const [target] = await db
      .select()
      .from(memberships)
      .where(
        and(
          eq(memberships.id, membershipId),
          eq(memberships.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!target) throw Errors.notFound('成员不存在');
    if (input.storeId && !auth.activeOrg.stores.some((s) => s.id === input.storeId)) {
      throw Errors.badRequest('门店不属于该组织');
    }

    const nextRole = input.role ?? target.role;
    const nextStoreId = input.storeId !== undefined ? input.storeId : target.storeId;
    if (target.role === 'owner' && nextRole !== 'owner') {
      const [{ value: owners }] = await db
        .select({ value: count() })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, auth.activeOrg.organizationId),
            eq(memberships.role, 'owner'),
          ),
        );
      if (Number(owners) <= 1) throw Errors.badRequest('组织至少需要一位老板');
    }
    if (nextRole !== 'owner' && !nextStoreId) {
      throw Errors.badRequest('店长和员工必须指定门店');
    }

    const [updated] = await db
      .update(memberships)
      .set({
        role: input.role ?? target.role,
        storeId: input.storeId !== undefined ? input.storeId : target.storeId,
        updatedAt: new Date(),
      })
      .where(eq(memberships.id, membershipId))
      .returning();
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'membership.update',
      entityType: 'membership',
      entityId: membershipId,
      metadata: { role: updated?.role, storeId: updated?.storeId },
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });

  app.delete('/members/:membershipId', async (request) => {
    const auth = requireRole(request, ['owner']);
    const { membershipId } = parseInput(z.object({ membershipId: z.uuid() }), request.params);
    const [target] = await db
      .select()
      .from(memberships)
      .where(
        and(
          eq(memberships.id, membershipId),
          eq(memberships.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!target) throw Errors.notFound('成员不存在');
    if (target.role === 'owner') {
      const [{ value: owners }] = await db
        .select({ value: count() })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, auth.activeOrg.organizationId),
            eq(memberships.role, 'owner'),
          ),
        );
      if (Number(owners) <= 1) throw Errors.badRequest('组织至少需要一位老板');
    }
    await db.transaction(async (tx) => {
      await tx
        .update(staff)
        .set({ userId: null, updatedAt: new Date() })
        .where(
          and(
            eq(staff.organizationId, auth.activeOrg.organizationId),
            eq(staff.userId, target.userId),
          ),
        );
      await tx.delete(memberships).where(eq(memberships.id, membershipId));
    });
    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'membership.delete',
      entityType: 'membership',
      entityId: membershipId,
      ip: request.ip,
      requestId: request.id,
    });
    return { ok: true };
  });
}
