import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { IdSchema, IsoDateSchema } from '@bossai/shared';
import { db } from '../db/client';
import { staff, timeEntries } from '../db/schema';
import {
  assertStoreAccess,
  getStaffProfile,
  requireAuth,
  type AuthContext,
} from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { addDays, mondayOfWeek, todayInZone } from '../lib/dates';
import { recordAudit } from '../services/audit';

const StoreParamsSchema = z.object({ storeId: IdSchema });
const ClockBodySchema = z.object({
  storeId: IdSchema,
  staffId: IdSchema.optional(),
});
const TimeEntryQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});

type TimeEntryRow = typeof timeEntries.$inferSelect;

function toEntry(row: TimeEntryRow) {
  return {
    id: row.id,
    storeId: row.storeId,
    staffId: row.staffId,
    clockInAt: row.clockInAt.toISOString(),
    clockOutAt: row.clockOutAt ? row.clockOutAt.toISOString() : null,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  };
}

async function resolveStaffId(
  auth: AuthContext,
  storeId: string,
  requestedStaffId?: string,
): Promise<string> {
  const orgId = auth.activeOrg.organizationId;
  const canManage = auth.activeOrg.role === 'owner' || auth.activeOrg.role === 'manager';

  if (requestedStaffId) {
    if (!canManage) {
      const self = await getStaffProfile(auth);
      if (!self || self.id !== requestedStaffId) {
        throw Errors.forbidden('只能为自己打卡');
      }
    }
    const [row] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.id, requestedStaffId),
          eq(staff.organizationId, orgId),
          eq(staff.storeId, storeId),
        ),
      )
      .limit(1);
    if (!row) throw Errors.badRequest('员工不属于该门店');
    return row.id;
  }

  const self = await getStaffProfile(auth);
  if (!self) throw Errors.badRequest('请指定员工');
  if (self.storeId !== storeId) throw Errors.forbidden('没有该门店的打卡权限');
  return self.id;
}

export async function registerTimeclockRoutes(app: FastifyInstance): Promise<void> {
  app.post('/timeclock/clock-in', async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(ClockBodySchema, request.body);
    assertStoreAccess(auth, input.storeId);
    const orgId = auth.activeOrg.organizationId;
    const staffId = await resolveStaffId(auth, input.storeId, input.staffId);

    const [open] = await db
      .select({ id: timeEntries.id })
      .from(timeEntries)
      .where(
        and(
          eq(timeEntries.organizationId, orgId),
          eq(timeEntries.staffId, staffId),
          isNull(timeEntries.clockOutAt),
        ),
      )
      .limit(1);
    if (open) throw Errors.conflict('该员工已有未打卡下班的记录');

    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: orgId,
        storeId: input.storeId,
        staffId,
        clockInAt: new Date(),
        source: 'app',
      })
      .returning();
    if (!entry) throw new Error('Failed to clock in');

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'timeclock.clock_in',
      entityType: 'time_entry',
      entityId: entry.id,
      metadata: { storeId: input.storeId, staffId },
      ip: request.ip,
      requestId: request.id,
    });

    return { entry: toEntry(entry) };
  });

  app.post('/timeclock/clock-out', async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(ClockBodySchema, request.body);
    assertStoreAccess(auth, input.storeId);
    const orgId = auth.activeOrg.organizationId;
    const staffId = await resolveStaffId(auth, input.storeId, input.staffId);

    const [open] = await db
      .select({ id: timeEntries.id })
      .from(timeEntries)
      .where(
        and(
          eq(timeEntries.organizationId, orgId),
          eq(timeEntries.staffId, staffId),
          isNull(timeEntries.clockOutAt),
        ),
      )
      .orderBy(desc(timeEntries.clockInAt))
      .limit(1);
    if (!open) throw Errors.conflict('没有未结束的打卡记录');

    const [entry] = await db
      .update(timeEntries)
      .set({ clockOutAt: new Date() })
      .where(
        and(eq(timeEntries.id, open.id), eq(timeEntries.organizationId, orgId)),
      )
      .returning();
    if (!entry) throw Errors.notFound('打卡记录不存在');

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'timeclock.clock_out',
      entityType: 'time_entry',
      entityId: entry.id,
      metadata: { storeId: input.storeId, staffId },
      ip: request.ip,
      requestId: request.id,
    });

    return { entry: toEntry(entry) };
  });

  app.get('/stores/:storeId/time-entries', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const query = parseInput(TimeEntryQuerySchema, request.query);

    let staffId: string | undefined;
    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) return { entries: [] };
      staffId = profile.id;
    }

    const currentStart = mondayOfWeek(todayInZone(store.timezone));
    const from = query.from ?? (query.to ? mondayOfWeek(query.to) : currentStart);
    const to = query.to ?? (query.from ? addDays(query.from, 6) : addDays(currentStart, 6));
    if (from > to) throw Errors.badRequest('开始日期不能晚于结束日期');

    const conditions = [
      eq(timeEntries.organizationId, orgId),
      eq(timeEntries.storeId, storeId),
      gte(timeEntries.clockInAt, new Date(`${from}T00:00:00.000Z`)),
      lt(timeEntries.clockInAt, new Date(`${addDays(to, 1)}T00:00:00.000Z`)),
    ];
    if (staffId) conditions.push(eq(timeEntries.staffId, staffId));

    const rows = await db
      .select()
      .from(timeEntries)
      .where(and(...conditions))
      .orderBy(desc(timeEntries.clockInAt));

    return { entries: rows.map(toEntry) };
  });
}
