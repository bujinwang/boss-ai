import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, inArray, lte, notInArray, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  ALBERTA_DEFAULT_POLICY,
  CreateShiftSchema,
  CreateShiftsBatchSchema,
  DateRangeSchema,
  GenerateScheduleSchema,
  IdSchema,
  IsoDateSchema,
  PublishScheduleSchema,
  SWAP_STATUSES,
  SwapDecisionSchema,
  SwapRequestSchema,
  UpdateShiftSchema,
  findReplacementCandidates,
  generateSchedule,
  validateShiftSet,
  type SchedulingPolicy,
  type Shift,
  type ShiftInput,
  type ShiftStatus,
  type ShiftViolation,
  type StaffProfile,
  type SwapRequest,
} from '@bossai/shared';
import { db } from '../db/client';
import { scheduleRules, shiftSwapRequests, shifts, staff } from '../db/schema';
import { assertStoreAccess, getStaffProfile, requireAuth, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { addDays, mondayOfWeek, todayInZone } from '../lib/dates';
import { recordAudit } from '../services/audit';

const StoreParamsSchema = z.object({ storeId: IdSchema });
const ShiftParamsSchema = z.object({ shiftId: IdSchema });
const SwapParamsSchema = z.object({ swapId: IdSchema });
const ShiftQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});
const SwapQuerySchema = z.object({ status: z.enum(SWAP_STATUSES).optional() });

const shiftColumns = {
  id: shifts.id,
  storeId: shifts.storeId,
  staffId: shifts.staffId,
  date: shifts.date,
  startTime: shifts.startTime,
  endTime: shifts.endTime,
  status: shifts.status,
  notes: shifts.notes,
  publishedAt: shifts.publishedAt,
  staffName: staff.name,
};

interface ShiftRow {
  id: string;
  storeId: string;
  staffId: string;
  date: string;
  startTime: string;
  endTime: string;
  status: ShiftStatus;
  notes: string | null;
  publishedAt: Date | null;
  staffName: string;
}

type SwapRow = typeof shiftSwapRequests.$inferSelect;
type ScheduleRuleRow = typeof scheduleRules.$inferSelect;

function normalizeTime(value: string): string {
  return value.slice(0, 5);
}

function assertShiftTimes(start: string, end: string): void {
  if (normalizeTime(start) === normalizeTime(end)) {
    throw Errors.badRequest('班次开始和结束时间不能相同');
  }
}

function toShiftInput(row: ShiftRow): ShiftInput {
  return {
    id: row.id,
    staffId: row.staffId,
    date: row.date,
    start: normalizeTime(row.startTime),
    end: normalizeTime(row.endTime),
    status: row.status,
  };
}

function toShift(row: ShiftRow, conflictCodes: string[]): Shift {
  return {
    id: row.id,
    storeId: row.storeId,
    staffId: row.staffId,
    staffName: row.staffName,
    date: row.date,
    start: normalizeTime(row.startTime),
    end: normalizeTime(row.endTime),
    status: row.status,
    notes: row.notes,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    conflictCodes,
  };
}

function toSwap(row: SwapRow): SwapRequest {
  return {
    id: row.id,
    shiftId: row.shiftId,
    storeId: row.storeId,
    requestedByStaffId: row.requestedByStaffId,
    targetStaffId: row.targetStaffId,
    reason: row.reason,
    status: row.status,
    compliance: row.compliance,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPolicy(row: ScheduleRuleRow | undefined): SchedulingPolicy {
  if (!row) return ALBERTA_DEFAULT_POLICY;
  return {
    minRestHours: row.minRestHours,
    weeklyOvertimeHours: row.weeklyOvertimeHours,
    dailyOvertimeHours: row.dailyOvertimeHours,
    maxWeeklyHours: row.maxWeeklyHours,
    maxConsecutiveDays: row.maxConsecutiveDays,
    requiredCertifications: row.requiredCertifications,
    minorRestriction: {
      earliestStart: normalizeTime(row.minorEarliestStart),
      latestEnd: normalizeTime(row.minorLatestEnd),
    },
  };
}

async function loadPolicy(storeId: string): Promise<SchedulingPolicy> {
  const [row] = await db
    .select()
    .from(scheduleRules)
    .where(eq(scheduleRules.storeId, storeId))
    .limit(1);
  return toPolicy(row);
}

async function loadStaffProfiles(
  organizationId: string,
  storeId: string,
  activeOnly: boolean,
): Promise<StaffProfile[]> {
  const conditions = [eq(staff.organizationId, organizationId), eq(staff.storeId, storeId)];
  if (activeOnly) conditions.push(eq(staff.active, true));
  const rows = await db
    .select()
    .from(staff)
    .where(and(...conditions))
    .orderBy(staff.name);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    certifications: row.certifications ?? [],
    availability: row.availability ?? [],
    isMinor: row.isMinor,
    hourlyWageCents: row.hourlyWageCents,
  }));
}

async function loadShiftRows(
  organizationId: string,
  storeId: string,
  from?: string,
  to?: string,
  staffId?: string,
): Promise<ShiftRow[]> {
  const conditions = [eq(shifts.organizationId, organizationId), eq(shifts.storeId, storeId)];
  if (from) conditions.push(gte(shifts.date, from));
  if (to) conditions.push(lte(shifts.date, to));
  if (staffId) conditions.push(eq(shifts.staffId, staffId));
  return db
    .select(shiftColumns)
    .from(shifts)
    .innerJoin(staff, eq(staff.id, shifts.staffId))
    .where(and(...conditions))
    .orderBy(shifts.date, shifts.startTime);
}

async function getShiftRow(organizationId: string, shiftId: string): Promise<ShiftRow | null> {
  const [row] = await db
    .select(shiftColumns)
    .from(shifts)
    .innerJoin(staff, eq(staff.id, shifts.staffId))
    .where(and(eq(shifts.id, shiftId), eq(shifts.organizationId, organizationId)))
    .limit(1);
  return row ?? null;
}

async function findStoreStaff(
  organizationId: string,
  storeId: string,
  staffId: string,
  activeOnly: boolean,
): Promise<{ id: string } | null> {
  const conditions = [
    eq(staff.id, staffId),
    eq(staff.organizationId, organizationId),
    eq(staff.storeId, storeId),
  ];
  if (activeOnly) conditions.push(eq(staff.active, true));
  const [row] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(...conditions))
    .limit(1);
  return row ?? null;
}

function weekRange(date: string): { from: string; to: string } {
  const start = mondayOfWeek(date);
  return { from: start, to: addDays(start, 6) };
}

function conflictMapFromViolations(
  rows: ShiftRow[],
  violations: ShiftViolation[],
): Map<string, string[]> {
  const errors = violations.filter((violation) => violation.severity === 'error');
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const codes: string[] = [];
    for (const violation of errors) {
      const matches =
        violation.shiftIds && violation.shiftIds.length > 0
          ? violation.shiftIds.includes(row.id)
          : violation.staffId === row.staffId &&
            (!violation.date || violation.date === row.date);
      if (matches && !codes.includes(violation.code)) codes.push(violation.code);
    }
    map.set(row.id, codes);
  }
  return map;
}

function computeConflictMap(
  rows: ShiftRow[],
  profiles: StaffProfile[],
  policy: SchedulingPolicy,
): Map<string, string[]> {
  if (rows.length === 0) return new Map();
  return conflictMapFromViolations(
    rows,
    validateShiftSet(rows.map(toShiftInput), profiles, policy),
  );
}

export async function registerScheduleRoutes(app: FastifyInstance): Promise<void> {
  app.get('/stores/:storeId/shifts', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const query = parseInput(ShiftQuerySchema, request.query);
    const orgId = auth.activeOrg.organizationId;

    const currentStart = mondayOfWeek(todayInZone(store.timezone));
    const from = query.from ?? (query.to ? mondayOfWeek(query.to) : currentStart);
    const to = query.to ?? (query.from ? addDays(query.from, 6) : addDays(currentStart, 6));
    if (from > to) throw Errors.badRequest('开始日期不能晚于结束日期');

    let staffId: string | undefined;
    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) return { shifts: [] };
      staffId = profile.id;
    }

    const rows = await loadShiftRows(orgId, storeId, from, to, staffId);
    const profiles = await loadStaffProfiles(orgId, storeId, false);
    const policy = await loadPolicy(storeId);
    const conflicts = computeConflictMap(rows, profiles, policy);

    return {
      shifts: rows.map((row) => toShift(row, conflicts.get(row.id) ?? [])),
    };
  });

  app.post('/stores/:storeId/shifts', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const input = parseInput(CreateShiftSchema.omit({ storeId: true }), request.body);
    assertShiftTimes(input.start, input.end);

    const member = await findStoreStaff(orgId, storeId, input.staffId, true);
    if (!member) throw Errors.badRequest('员工不属于该门店或已停用');

    const [created] = await db
      .insert(shifts)
      .values({
        organizationId: orgId,
        storeId,
        staffId: input.staffId,
        date: input.date,
        startTime: input.start,
        endTime: input.end,
        notes: input.notes ?? null,
        status: 'draft',
        createdBy: auth.user.id,
      })
      .returning({ id: shifts.id });
    if (!created) throw new Error('Failed to create shift');

    const range = weekRange(input.date);
    const rows = await loadShiftRows(orgId, storeId, range.from, range.to);
    const profiles = await loadStaffProfiles(orgId, storeId, false);
    const policy = await loadPolicy(storeId);
    const conflicts = computeConflictMap(rows, profiles, policy);
    const row = rows.find((item) => item.id === created.id);
    if (!row) throw Errors.notFound('班次不存在');

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'shift.create',
      entityType: 'shift',
      entityId: row.id,
      metadata: { storeId, staffId: row.staffId, date: row.date },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ shift: toShift(row, conflicts.get(row.id) ?? []) });
  });

  app.post('/stores/:storeId/shifts/batch', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const input = parseInput(CreateShiftsBatchSchema.omit({ storeId: true }), request.body);
    for (const shift of input.shifts) assertShiftTimes(shift.start, shift.end);

    const staffIds = [...new Set(input.shifts.map((shift) => shift.staffId))];
    const members = await db
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.organizationId, orgId),
          eq(staff.storeId, storeId),
          eq(staff.active, true),
          inArray(staff.id, staffIds),
        ),
      );
    if (members.length !== staffIds.length) {
      throw Errors.badRequest('存在不属于该门店或已停用的员工');
    }

    const inserted = await db.transaction(async (tx) =>
      tx
        .insert(shifts)
        .values(
          input.shifts.map((shift) => ({
            organizationId: orgId,
            storeId,
            staffId: shift.staffId,
            date: shift.date,
            startTime: shift.start,
            endTime: shift.end,
            notes: shift.notes ?? null,
            status: 'draft' as const,
            createdBy: auth.user.id,
          })),
        )
        .returning({ id: shifts.id }),
    );

    const dates = input.shifts.map((shift) => shift.date).sort();
    const fallbackDate = todayInZone();
    const from = mondayOfWeek(dates[0] ?? fallbackDate);
    const to = addDays(mondayOfWeek(dates[dates.length - 1] ?? from), 6);
    const rows = await loadShiftRows(orgId, storeId, from, to);
    const profiles = await loadStaffProfiles(orgId, storeId, false);
    const policy = await loadPolicy(storeId);
    const violations = validateShiftSet(
      rows.map(toShiftInput),
      profiles,
      policy,
    );
    const conflicts = conflictMapFromViolations(rows, violations);
    const insertedIds = new Set(inserted.map((row) => row.id));

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'shift.batch_create',
      entityType: 'shift',
      entityId: null,
      metadata: { storeId, count: inserted.length },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({
      shifts: rows
        .filter((row) => insertedIds.has(row.id))
        .map((row) => toShift(row, conflicts.get(row.id) ?? [])),
      violations,
    });
  });

  app.patch('/shifts/:shiftId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { shiftId } = parseInput(ShiftParamsSchema, request.params);
    const orgId = auth.activeOrg.organizationId;

    const existing = await getShiftRow(orgId, shiftId);
    if (!existing) throw Errors.notFound('班次不存在');
    assertStoreAccess(auth, existing.storeId);

    const input = parseInput(UpdateShiftSchema, request.body);
    assertShiftTimes(
      input.start ?? existing.startTime,
      input.end ?? existing.endTime,
    );
    if (input.staffId !== undefined) {
      const member = await findStoreStaff(orgId, existing.storeId, input.staffId, true);
      if (!member) throw Errors.badRequest('员工不属于该门店或已停用');
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.staffId !== undefined) patch.staffId = input.staffId;
    if (input.date !== undefined) patch.date = input.date;
    if (input.start !== undefined) patch.startTime = input.start;
    if (input.end !== undefined) patch.endTime = input.end;
    if (input.notes !== undefined) patch.notes = input.notes;

    const [updated] = await db
      .update(shifts)
      .set(patch)
      .where(and(eq(shifts.id, shiftId), eq(shifts.organizationId, orgId)))
      .returning({ id: shifts.id });
    if (!updated) throw Errors.notFound('班次不存在');

    const row = await getShiftRow(orgId, shiftId);
    if (!row) throw Errors.notFound('班次不存在');
    const range = weekRange(row.date);
    const rows = await loadShiftRows(orgId, row.storeId, range.from, range.to);
    const profiles = await loadStaffProfiles(orgId, row.storeId, false);
    const policy = await loadPolicy(row.storeId);
    const conflicts = computeConflictMap(rows, profiles, policy);

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'shift.update',
      entityType: 'shift',
      entityId: shiftId,
      metadata: patch,
      ip: request.ip,
      requestId: request.id,
    });

    return { shift: toShift(row, conflicts.get(row.id) ?? []) };
  });

  app.delete('/shifts/:shiftId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { shiftId } = parseInput(ShiftParamsSchema, request.params);
    const orgId = auth.activeOrg.organizationId;

    const existing = await getShiftRow(orgId, shiftId);
    if (!existing) throw Errors.notFound('班次不存在');
    assertStoreAccess(auth, existing.storeId);

    await db
      .delete(shifts)
      .where(and(eq(shifts.id, shiftId), eq(shifts.organizationId, orgId)));

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'shift.delete',
      entityType: 'shift',
      entityId: shiftId,
      metadata: { storeId: existing.storeId, date: existing.date },
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true };
  });

  app.post('/stores/:storeId/shifts/publish', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const input = parseInput(PublishScheduleSchema.omit({ storeId: true }), request.body);
    if (input.from > input.to) throw Errors.badRequest('开始日期不能晚于结束日期');

    const rows = await loadShiftRows(orgId, storeId, input.from, input.to);
    const profiles = await loadStaffProfiles(orgId, storeId, false);
    const policy = await loadPolicy(storeId);
    const errors = validateShiftSet(rows.map(toShiftInput), profiles, policy).filter(
      (violation) => violation.severity === 'error',
    );
    if (errors.length > 0) {
      throw Errors.conflict('班表仍有合规错误，修正后才能发布', { violations: errors });
    }

    const now = new Date();
    const published = await db
      .update(shifts)
      .set({ status: 'published', publishedAt: now, updatedAt: now })
      .where(
        and(
          eq(shifts.organizationId, orgId),
          eq(shifts.storeId, storeId),
          gte(shifts.date, input.from),
          lte(shifts.date, input.to),
          notInArray(shifts.status, ['completed', 'cancelled']),
        ),
      )
      .returning({ id: shifts.id });

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'shift.publish',
      entityType: 'shift',
      entityId: null,
      metadata: { storeId, from: input.from, to: input.to, published: published.length },
      ip: request.ip,
      requestId: request.id,
    });

    return { published: published.length };
  });

  app.post('/stores/:storeId/schedule/validate', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const input = parseInput(DateRangeSchema, request.body);

    const rows = await loadShiftRows(orgId, storeId, input.from, input.to);
    const profiles = await loadStaffProfiles(orgId, storeId, false);
    const policy = await loadPolicy(storeId);
    const violations = validateShiftSet(rows.map(toShiftInput), profiles, policy);

    return { violations };
  });

  app.post('/stores/:storeId/schedule/generate', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const input = parseInput(GenerateScheduleSchema.omit({ storeId: true }), request.body);

    const profiles = await loadStaffProfiles(orgId, storeId, true);
    const policy = await loadPolicy(storeId);
    const result = generateSchedule(input.demands, profiles, policy);
    const violations = validateShiftSet(
      result.shifts.map((shift) => ({
        staffId: shift.staffId,
        date: shift.date,
        start: shift.start,
        end: shift.end,
      })),
      profiles,
      policy,
    );

    return { shifts: result.shifts, unfilled: result.unfilled, violations };
  });

  app.get('/shifts/:shiftId/replacements', async (request) => {
    const auth = requireAuth(request);
    const { shiftId } = parseInput(ShiftParamsSchema, request.params);
    const orgId = auth.activeOrg.organizationId;

    const row = await getShiftRow(orgId, shiftId);
    if (!row) throw Errors.notFound('班次不存在');
    assertStoreAccess(auth, row.storeId);

    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile || profile.id !== row.staffId) {
        throw Errors.forbidden('只能查看自己班次的候选人');
      }
    }

    const weekStart = mondayOfWeek(row.date);
    const rows = await loadShiftRows(
      orgId,
      row.storeId,
      addDays(weekStart, -1),
      addDays(weekStart, 7),
    );
    const profiles = await loadStaffProfiles(orgId, row.storeId, true);
    const policy = await loadPolicy(row.storeId);
    const candidates = findReplacementCandidates(
      toShiftInput(row),
      rows.map(toShiftInput),
      profiles,
      policy,
    );

    return { candidates };
  });

  app.get('/stores/:storeId/swaps', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const orgId = auth.activeOrg.organizationId;
    const query = parseInput(SwapQuerySchema, request.query);

    const conditions = [
      eq(shiftSwapRequests.organizationId, orgId),
      eq(shiftSwapRequests.storeId, storeId),
    ];
    if (query.status) conditions.push(eq(shiftSwapRequests.status, query.status));
    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) return { swaps: [] };
      const visibility = or(
        eq(shiftSwapRequests.requestedByStaffId, profile.id),
        eq(shiftSwapRequests.targetStaffId, profile.id),
      );
      if (visibility) conditions.push(visibility);
    }

    const rows = await db
      .select()
      .from(shiftSwapRequests)
      .where(and(...conditions))
      .orderBy(desc(shiftSwapRequests.createdAt));

    return { swaps: rows.map(toSwap) };
  });

  app.post('/swaps', async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(SwapRequestSchema, request.body);
    const orgId = auth.activeOrg.organizationId;

    const shiftRow = await getShiftRow(orgId, input.shiftId);
    if (!shiftRow) throw Errors.notFound('班次不存在');
    assertStoreAccess(auth, shiftRow.storeId);

    const target = await findStoreStaff(orgId, shiftRow.storeId, input.targetStaffId, true);
    if (!target) throw Errors.badRequest('目标员工不属于该门店或已停用');
    if (input.targetStaffId === shiftRow.staffId) {
      throw Errors.badRequest('不能将班次换给自己');
    }

    let requestedByStaffId = shiftRow.staffId;
    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile || profile.id !== shiftRow.staffId) {
        throw Errors.forbidden('只能为自己的班次发起换班');
      }
      requestedByStaffId = profile.id;
    }

    const [pending] = await db
      .select({ id: shiftSwapRequests.id })
      .from(shiftSwapRequests)
      .where(
        and(
          eq(shiftSwapRequests.organizationId, orgId),
          eq(shiftSwapRequests.shiftId, shiftRow.id),
          eq(shiftSwapRequests.status, 'pending'),
        ),
      )
      .limit(1);
    if (pending) throw Errors.conflict('该班次已有待处理的换班申请');

    const weekStart = mondayOfWeek(shiftRow.date);
    const rows = await loadShiftRows(
      orgId,
      shiftRow.storeId,
      addDays(weekStart, -1),
      addDays(weekStart, 7),
    );
    const profiles = await loadStaffProfiles(orgId, shiftRow.storeId, true);
    const policy = await loadPolicy(shiftRow.storeId);
    const candidates = findReplacementCandidates(
      toShiftInput(shiftRow),
      rows.map(toShiftInput),
      profiles,
      policy,
    );
    const candidate = candidates.find((item) => item.staffId === input.targetStaffId);
    const compliance = candidate
      ? {
          eligible: candidate.eligible,
          blockers: candidate.blockers,
          reasons: candidate.reasons,
        }
      : {
          eligible: false,
          blockers: ['目标员工无法接替该班次'],
          reasons: [],
        };

    const [swap] = await db
      .insert(shiftSwapRequests)
      .values({
        organizationId: orgId,
        storeId: shiftRow.storeId,
        shiftId: shiftRow.id,
        requestedByStaffId,
        targetStaffId: input.targetStaffId,
        reason: input.reason,
        status: 'pending',
        compliance,
      })
      .returning();
    if (!swap) throw new Error('Failed to create swap request');

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'swap.create',
      entityType: 'shift_swap_request',
      entityId: swap.id,
      metadata: {
        storeId: shiftRow.storeId,
        shiftId: shiftRow.id,
        requestedByStaffId,
        targetStaffId: input.targetStaffId,
        eligible: compliance.eligible,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ swap: toSwap(swap) });
  });

  app.post('/swaps/:swapId/decision', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { swapId } = parseInput(SwapParamsSchema, request.params);
    const orgId = auth.activeOrg.organizationId;

    const [swap] = await db
      .select()
      .from(shiftSwapRequests)
      .where(
        and(
          eq(shiftSwapRequests.id, swapId),
          eq(shiftSwapRequests.organizationId, orgId),
        ),
      )
      .limit(1);
    if (!swap) throw Errors.notFound('换班申请不存在');
    assertStoreAccess(auth, swap.storeId);
    if (swap.status !== 'pending') throw Errors.conflict('该换班申请已处理');

    const input = parseInput(SwapDecisionSchema, request.body);
    if (input.decision === 'approved' && !swap.compliance.eligible) {
      throw Errors.conflict('该换班未通过合规检查，不能批准', {
        blockers: swap.compliance.blockers,
      });
    }
    const existingShift = await getShiftRow(orgId, swap.shiftId);
    if (!existingShift) throw Errors.notFound('班次不存在');

    await db.transaction(async (tx) => {
      await tx
        .update(shiftSwapRequests)
        .set({
          status: input.decision,
          reviewedBy: auth.user.id,
          reviewedAt: new Date(),
          reviewNote: input.note ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(shiftSwapRequests.id, swapId),
            eq(shiftSwapRequests.organizationId, orgId),
          ),
        );

      if (input.decision === 'approved') {
        const now = new Date();
        await tx
          .update(shifts)
          .set({
            staffId: swap.targetStaffId,
            status: 'published',
            publishedAt: now,
            updatedAt: now,
          })
          .where(
            and(eq(shifts.id, swap.shiftId), eq(shifts.organizationId, orgId)),
          );
      }
    });

    const [updatedSwap] = await db
      .select()
      .from(shiftSwapRequests)
      .where(
        and(
          eq(shiftSwapRequests.id, swapId),
          eq(shiftSwapRequests.organizationId, orgId),
        ),
      )
      .limit(1);
    const updatedShift = await getShiftRow(orgId, swap.shiftId);
    if (!updatedSwap || !updatedShift) throw Errors.notFound('换班申请不存在');

    const range = weekRange(updatedShift.date);
    const rows = await loadShiftRows(orgId, updatedShift.storeId, range.from, range.to);
    const profiles = await loadStaffProfiles(orgId, updatedShift.storeId, false);
    const policy = await loadPolicy(updatedShift.storeId);
    const conflicts = computeConflictMap(rows, profiles, policy);

    await recordAudit({
      organizationId: orgId,
      actorUserId: auth.user.id,
      action: 'swap.decision',
      entityType: 'shift_swap_request',
      entityId: swapId,
      metadata: {
        storeId: swap.storeId,
        shiftId: swap.shiftId,
        decision: input.decision,
        targetStaffId: swap.targetStaffId,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return {
      swap: toSwap(updatedSwap),
      shift: toShift(updatedShift, conflicts.get(updatedShift.id) ?? []),
    };
  });
}
