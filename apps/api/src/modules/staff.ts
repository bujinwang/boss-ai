import type { FastifyInstance } from 'fastify';
import { and, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  CreateStaffSchema,
  IdSchema,
  UpdateStaffSchema,
  shiftHours,
  type Staff,
} from '@bossai/shared';
import { db } from '../db/client';
import { memberships, shifts, staff } from '../db/schema';
import { assertStoreAccess, getStaffProfile, requireAuth, requireRole } from '../auth/context';
import { revokeAllSessionsForUser } from '../auth/session';
import { Errors, parseInput } from '../lib/errors';
import { addDays, mondayOfWeek, todayInZone } from '../lib/dates';
import { recordAudit } from '../services/audit';

const StoreParamsSchema = z.object({ storeId: IdSchema });
const StaffParamsSchema = z.object({ storeId: IdSchema, staffId: IdSchema });

type StaffRow = typeof staff.$inferSelect;

function normalizeTime(value: string): string {
  return value.slice(0, 5);
}

function toStaff(row: StaffRow, weeklyHours: number): Staff {
  return {
    id: row.id,
    storeId: row.storeId,
    userId: row.userId,
    name: row.name,
    position: row.position,
    certifications: row.certifications ?? [],
    availability: row.availability ?? [],
    hourlyWageCents: row.hourlyWageCents,
    isMinor: row.isMinor,
    active: row.active,
    weeklyHours: Math.round(weeklyHours * 100) / 100,
  };
}

async function weeklyHoursByStaff(
  organizationId: string,
  storeId: string,
  weekStart: string,
): Promise<Map<string, number>> {
  const weekEnd = addDays(weekStart, 6);
  const rows = await db
    .select({
      staffId: shifts.staffId,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      status: shifts.status,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.organizationId, organizationId),
        eq(shifts.storeId, storeId),
        gte(shifts.date, weekStart),
        lte(shifts.date, weekEnd),
      ),
    );
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.status === 'cancelled') continue;
    const hours = shiftHours(normalizeTime(row.startTime), normalizeTime(row.endTime));
    totals.set(row.staffId, (totals.get(row.staffId) ?? 0) + hours);
  }
  return totals;
}

export async function registerStaffRoutes(app: FastifyInstance): Promise<void> {
  app.get('/stores/:storeId/staff', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;

    let staffIdFilter: string | null = null;
    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) return { staff: [] };
      staffIdFilter = profile.id;
    }

    const conditions = [eq(staff.organizationId, orgId), eq(staff.storeId, storeId)];
    if (staffIdFilter) conditions.push(eq(staff.id, staffIdFilter));

    const rows = await db
      .select()
      .from(staff)
      .where(and(...conditions))
      .orderBy(staff.name);

    const weekStart = mondayOfWeek(todayInZone(store.timezone));
    const hours = await weeklyHoursByStaff(orgId, storeId, weekStart);

    return { staff: rows.map((row) => toStaff(row, hours.get(row.id) ?? 0)) };
  });

  app.post('/stores/:storeId/staff', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;

    const input = parseInput(CreateStaffSchema.omit({ storeId: true }), request.body);
    const [row] = await db
      .insert(staff)
      .values({
        organizationId: orgId,
        storeId,
        name: input.name,
        position: input.position,
        certifications: input.certifications,
        availability: input.availability,
        hourlyWageCents: input.hourlyWageCents,
        isMinor: input.isMinor,
      })
      .returning();
    if (!row) throw new Error('Failed to create staff member');

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'staff.create',
      entityType: 'staff',
      entityId: row.id,
      metadata: { storeId, name: row.name, position: row.position },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ staff: toStaff(row, 0) });
  });

  app.patch('/stores/:storeId/staff/:staffId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId, staffId } = parseInput(StaffParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;

    const input = parseInput(UpdateStaffSchema, request.body);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.position !== undefined) patch.position = input.position;
    if (input.certifications !== undefined) patch.certifications = input.certifications;
    if (input.availability !== undefined) patch.availability = input.availability;
    if (input.hourlyWageCents !== undefined) patch.hourlyWageCents = input.hourlyWageCents;
    if (input.isMinor !== undefined) patch.isMinor = input.isMinor;

    const [row] = await db
      .update(staff)
      .set(patch)
      .where(
        and(
          eq(staff.id, staffId),
          eq(staff.organizationId, orgId),
          eq(staff.storeId, storeId),
        ),
      )
      .returning();
    if (!row) throw Errors.notFound('员工不存在');

    const weekStart = mondayOfWeek(todayInZone(store.timezone));
    const hours = await weeklyHoursByStaff(orgId, storeId, weekStart);

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'staff.update',
      entityType: 'staff',
      entityId: staffId,
      metadata: patch,
      ip: request.ip,
      requestId: request.id,
    });

    return { staff: toStaff(row, hours.get(row.id) ?? 0) };
  });

  app.delete('/stores/:storeId/staff/:staffId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId, staffId } = parseInput(StaffParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;

    const [row] = await db
      .update(staff)
      .set({ active: false, updatedAt: new Date() })
      .where(
        and(
          eq(staff.id, staffId),
          eq(staff.organizationId, orgId),
          eq(staff.storeId, storeId),
        ),
      )
      .returning({ id: staff.id, userId: staff.userId });
    if (!row) throw Errors.notFound('员工不存在');

    // Offboarding: a deactivated employee must not keep a staff membership or
    // an active session. Managers/owners keep their membership if they happen
    // to also have a staff row.
    if (row.userId) {
      const [membership] = await db
        .select({ id: memberships.id, role: memberships.role })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, orgId),
            eq(memberships.userId, row.userId),
          ),
        )
        .limit(1);
      if (membership?.role === 'staff') {
        await db.delete(memberships).where(eq(memberships.id, membership.id));
        await revokeAllSessionsForUser(row.userId);
      }
    }

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'staff.deactivate',
      entityType: 'staff',
      entityId: staffId,
      metadata: { storeId },
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true };
  });

  app.get('/me/staff', async (request) => {
    const auth = requireAuth(request);
    const orgId = auth.activeOrg.organizationId;
    const profile = await getStaffProfile(auth);
    if (!profile) return { staff: null };

    const [row] = await db
      .select()
      .from(staff)
      .where(and(eq(staff.id, profile.id), eq(staff.organizationId, orgId)))
      .limit(1);
    if (!row) return { staff: null };

    const store = auth.activeOrg.stores.find((s) => s.id === row.storeId);
    const weekStart = mondayOfWeek(todayInZone(store?.timezone ?? 'America/Edmonton'));
    const hours = await weeklyHoursByStaff(orgId, row.storeId, weekStart);

    return { staff: toStaff(row, hours.get(row.id) ?? 0) };
  });
}
