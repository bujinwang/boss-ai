import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  CreatePayrollRunSchema,
  IsoDateSchema,
  calculatePayrollRun,
  remittanceDueDate,
} from '@bossai/shared';
import { db } from '../db/client';
import {
  payrollLines,
  payrollRuns,
  shifts,
  staff,
  taxReminders,
  timeEntries,
} from '../db/schema';
import { assertStoreAccess, getStaffProfile, requireAuth, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import { endOfMonth, todayInZone } from '../lib/dates';

const storeParams = z.object({ storeId: z.uuid() });
const runParams = z.object({ runId: z.uuid() });

const PayrollListQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});

const TaxSummaryQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
});

const CreateTaxReminderSchema = z.object({
  type: z.string().trim().min(1).max(60),
  dueDate: IsoDateSchema,
  amountCents: z.number().int().min(0).max(1_000_000_000),
});

type PayrollRunRow = typeof payrollRuns.$inferSelect;

interface PayrollLineView {
  id: string;
  staffId: string;
  staffName: string;
  hours: number;
  grossCents: number;
  cppCents: number;
  eiCents: number;
  federalTaxCents: number;
  provincialTaxCents: number;
  netCents: number;
  warnings: string[];
}

function periodBounds(periodStart: string, periodEnd: string) {
  return {
    start: new Date(`${periodStart}T00:00:00.000Z`),
    end: new Date(`${periodEnd}T23:59:59.999Z`),
  };
}

function roundHours(hours: number): number {
  return Math.round(hours * 100) / 100;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

function shiftDurationHours(start: string, end: string): number {
  let minutes = timeToMinutes(end) - timeToMinutes(start);
  if (minutes <= 0) minutes += 24 * 60;
  return minutes / 60;
}

async function collectHours(
  organizationId: string,
  storeId: string,
  periodStart: string,
  periodEnd: string,
): Promise<Map<string, number>> {
  const bounds = periodBounds(periodStart, periodEnd);
  const hours = new Map<string, number>();

  const entries = await db
    .select({
      staffId: timeEntries.staffId,
      clockInAt: timeEntries.clockInAt,
      clockOutAt: timeEntries.clockOutAt,
    })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.organizationId, organizationId),
        eq(timeEntries.storeId, storeId),
        gte(timeEntries.clockInAt, bounds.start),
        lte(timeEntries.clockInAt, bounds.end),
        isNotNull(timeEntries.clockOutAt),
      ),
    );

  for (const entry of entries) {
    if (!entry.clockOutAt) continue;
    const duration = (entry.clockOutAt.getTime() - entry.clockInAt.getTime()) / 3_600_000;
    if (duration <= 0) continue;
    hours.set(entry.staffId, (hours.get(entry.staffId) ?? 0) + duration);
  }

  // Fallback for staff without time entries: published shifts in the period.
  const publishedShifts = await db
    .select({
      staffId: shifts.staffId,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.organizationId, organizationId),
        eq(shifts.storeId, storeId),
        gte(shifts.date, periodStart),
        lte(shifts.date, periodEnd),
        eq(shifts.status, 'published'),
      ),
    );

  const shiftHours = new Map<string, number>();
  for (const shift of publishedShifts) {
    if (hours.has(shift.staffId)) continue;
    const duration = shiftDurationHours(shift.startTime, shift.endTime);
    shiftHours.set(shift.staffId, (shiftHours.get(shift.staffId) ?? 0) + duration);
  }
  for (const [staffId, duration] of shiftHours) {
    if (!hours.has(staffId)) hours.set(staffId, duration);
  }

  for (const [staffId, duration] of hours) {
    hours.set(staffId, roundHours(duration));
  }
  return hours;
}

interface YtdTotals {
  grossCents: number;
  cppCents: number;
  eiCents: number;
}

async function loadYtdTotals(
  organizationId: string,
  taxYear: number,
): Promise<Map<string, YtdTotals>> {
  const rows = await db
    .select({
      staffId: payrollLines.staffId,
      grossCents: sql<number>`coalesce(sum(${payrollLines.grossCents}), 0)::int`,
      cppCents: sql<number>`coalesce(sum(${payrollLines.cppCents}), 0)::int`,
      eiCents: sql<number>`coalesce(sum(${payrollLines.eiCents}), 0)::int`,
    })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
    .where(
      and(
        eq(payrollRuns.organizationId, organizationId),
        eq(payrollRuns.taxYear, taxYear),
        // Draft runs are not authoritative; only approved/paid runs count
        // toward annual CPP/EI maximums.
        inArray(payrollRuns.status, ['approved', 'paid']),
      ),
    )
    .groupBy(payrollLines.staffId);

  return new Map(rows.map((row) => [row.staffId, row]));
}

async function fetchLines(runId: string, staffFilterId?: string): Promise<PayrollLineView[]> {
  const conditions = [eq(payrollLines.payrollRunId, runId)];
  if (staffFilterId) conditions.push(eq(payrollLines.staffId, staffFilterId));

  return db
    .select({
      id: payrollLines.id,
      staffId: payrollLines.staffId,
      staffName: staff.name,
      hours: payrollLines.hours,
      grossCents: payrollLines.grossCents,
      cppCents: payrollLines.cppCents,
      eiCents: payrollLines.eiCents,
      federalTaxCents: payrollLines.federalTaxCents,
      provincialTaxCents: payrollLines.provincialTaxCents,
      netCents: payrollLines.netCents,
      warnings: payrollLines.warnings,
    })
    .from(payrollLines)
    .innerJoin(staff, eq(staff.id, payrollLines.staffId))
    .where(and(...conditions))
    .orderBy(asc(staff.name));
}

function totalsForLines(lines: PayrollLineView[]) {
  return lines.reduce(
    (acc, line) => ({
      grossCents: acc.grossCents + line.grossCents,
      deductionsCents: acc.deductionsCents + (line.grossCents - line.netCents),
      netCents: acc.netCents + line.netCents,
    }),
    { grossCents: 0, deductionsCents: 0, netCents: 0 },
  );
}

function toPayrollRun(run: PayrollRunRow, lines: PayrollLineView[], staffScoped = false) {
  return {
    id: run.id,
    storeId: run.storeId,
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    taxYear: run.taxYear,
    status: run.status,
    provisionalRates: run.provisionalRates,
    totals: staffScoped
      ? totalsForLines(lines)
      : {
          grossCents: run.totals.grossCents,
          deductionsCents: run.totals.deductionsCents,
          netCents: run.totals.netCents,
        },
    lines,
    createdAt: run.createdAt.toISOString(),
  };
}

export async function registerPayrollRoutes(app: FastifyInstance): Promise<void> {
  app.post('/stores/:storeId/payroll/runs', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreatePayrollRunSchema.omit({ storeId: true }), request.body);

    if (input.periodStart > input.periodEnd) {
      throw Errors.badRequest('工资周期开始日期不能晚于结束日期');
    }
    if (
      Number(input.periodStart.slice(0, 4)) !== input.taxYear ||
      Number(input.periodEnd.slice(0, 4)) !== input.taxYear
    ) {
      throw Errors.badRequest('税务年度必须与工资周期所在年份一致');
    }

    const [overlapping] = await db
      .select({ id: payrollRuns.id })
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
          eq(payrollRuns.storeId, storeId),
          lte(payrollRuns.periodStart, input.periodEnd),
          gte(payrollRuns.periodEnd, input.periodStart),
        ),
      )
      .limit(1);
    if (overlapping) {
      throw Errors.conflict('该门店在此周期已有工资单，请先处理现有工资单');
    }

    const hoursByStaff = await collectHours(
      auth.activeOrg.organizationId,
      storeId,
      input.periodStart,
      input.periodEnd,
    );
    if (hoursByStaff.size === 0) {
      throw Errors.badRequest('该工资周期内没有可计算的工时记录');
    }

    const staffRows = await db
      .select()
      .from(staff)
      .where(
        and(
          eq(staff.organizationId, auth.activeOrg.organizationId),
          eq(staff.storeId, storeId),
          eq(staff.active, true),
        ),
      );
    const staffById = new Map(staffRows.map((row) => [row.id, row]));

    const payrollStaff = [...hoursByStaff.entries()]
      .filter(([staffId]) => staffById.has(staffId))
      .map(([staffId, hours]) => ({ staff: staffById.get(staffId)!, hours }));
    if (payrollStaff.length === 0) {
      throw Errors.badRequest('该工资周期内没有在职员工的工时记录');
    }

    const ytdByStaff = await loadYtdTotals(auth.activeOrg.organizationId, input.taxYear);

    const calculation = calculatePayrollRun({
      taxYear: input.taxYear,
      payPeriodsPerYear: input.payPeriodsPerYear,
      lines: payrollStaff.map(({ staff: member, hours }) => {
        const ytd = ytdByStaff.get(member.id);
        return {
          staffId: member.id,
          grossCents: Math.round(hours * member.hourlyWageCents),
          ytdGrossCents: ytd?.grossCents ?? 0,
          ytdCppCents: ytd?.cppCents ?? 0,
          ytdEiCents: ytd?.eiCents ?? 0,
        };
      }),
    });

    const run = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(payrollRuns)
        .values({
          organizationId: auth.activeOrg.organizationId,
          storeId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          taxYear: input.taxYear,
          status: 'draft',
          provisionalRates: calculation.provisionalRates,
          totals: {
            grossCents: calculation.totals.grossCents,
            deductionsCents: calculation.totals.deductionsCents,
            netCents: calculation.totals.netCents,
          },
          createdBy: auth.user.id,
        })
        .returning();
      if (!created) throw new Error('Failed to create payroll run');

      await tx.insert(payrollLines).values(
        calculation.lines.map((line) => ({
          payrollRunId: created.id,
          staffId: line.staffId,
          hours: hoursByStaff.get(line.staffId) ?? 0,
          grossCents: line.grossCents,
          cppCents: line.cppCents,
          eiCents: line.eiCents,
          federalTaxCents: line.federalTaxCents,
          provincialTaxCents: line.provincialTaxCents,
          netCents: line.netCents,
          warnings: line.warnings,
        })),
      );

      return created;
    });

    const lines = await fetchLines(run.id);

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'payroll.run.create',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: {
        storeId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        taxYear: input.taxYear,
        grossCents: run.totals.grossCents,
        netCents: run.totals.netCents,
        provisionalRates: run.provisionalRates,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ payrollRun: toPayrollRun(run, lines) });
  });

  app.get('/stores/:storeId/payroll/runs', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(storeParams, request.params);
    const store = assertStoreAccess(auth, storeId);
    const query = parseInput(PayrollListQuerySchema, request.query ?? {});
    const year = query.year ?? Number(todayInZone(store.timezone).slice(0, 4));

    const staffScoped = auth.activeOrg.role === 'staff';
    let staffFilterId: string | undefined;
    if (staffScoped) {
      const profile = await getStaffProfile(auth);
      if (!profile) return { payrollRuns: [] };
      staffFilterId = profile.id;
    }

    const runs = await db
      .select()
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
          eq(payrollRuns.storeId, storeId),
          eq(payrollRuns.taxYear, year),
        ),
      )
      .orderBy(desc(payrollRuns.periodEnd));

    const payrollRunsView = [];
    for (const run of runs) {
      const lines = await fetchLines(run.id, staffFilterId);
      if (staffScoped && lines.length === 0) continue;
      payrollRunsView.push(toPayrollRun(run, lines, staffScoped));
    }

    return { payrollRuns: payrollRunsView };
  });

  app.get('/payroll/runs/:runId', async (request) => {
    const auth = requireAuth(request);
    const { runId } = parseInput(runParams, request.params);

    const [run] = await db
      .select()
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.id, runId),
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!run) throw Errors.notFound('工资单不存在');
    if (run.storeId) assertStoreAccess(auth, run.storeId);

    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) throw Errors.forbidden('只能查看自己的工资单');
      const lines = await fetchLines(run.id, profile.id);
      if (lines.length === 0) throw Errors.forbidden('只能查看自己的工资单');
      return { payrollRun: toPayrollRun(run, lines, true) };
    }

    const lines = await fetchLines(run.id);
    return { payrollRun: toPayrollRun(run, lines) };
  });

  app.post('/payroll/runs/:runId/approve', async (request) => {
    const auth = requireRole(request, ['owner']);
    const { runId } = parseInput(runParams, request.params);

    const [run] = await db
      .select()
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.id, runId),
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!run) throw Errors.notFound('工资单不存在');
    if (run.storeId) assertStoreAccess(auth, run.storeId);
    if (run.status !== 'draft') {
      throw Errors.conflict('该工资单已审批或已支付，不能重复审批');
    }

    const [updated] = await db
      .update(payrollRuns)
      .set({ status: 'approved', approvedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(payrollRuns.id, runId),
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .returning();
    if (!updated) throw Errors.notFound('工资单不存在');

    const lines = await fetchLines(updated.id);

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'payroll.run.approve',
      entityType: 'payroll_run',
      entityId: updated.id,
      metadata: { storeId: updated.storeId, netCents: updated.totals.netCents },
      ip: request.ip,
      requestId: request.id,
    });

    return { payrollRun: toPayrollRun(updated, lines) };
  });

  app.get('/stores/:storeId/tax/summary', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(storeParams, request.params);
    const store = assertStoreAccess(auth, storeId);
    const query = parseInput(TaxSummaryQuerySchema, request.query ?? {});

    const today = todayInZone(store.timezone);
    const year = query.year ?? Number(today.slice(0, 4));
    const month = query.month ?? Number(today.slice(5, 7));
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd = endOfMonth(monthStart);
    const dueDate = remittanceDueDate(year, month);

    const runs = await db
      .select({ id: payrollRuns.id, status: payrollRuns.status })
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.organizationId, auth.activeOrg.organizationId),
          eq(payrollRuns.storeId, storeId),
          gte(payrollRuns.periodEnd, monthStart),
          lte(payrollRuns.periodEnd, monthEnd),
        ),
      );
    const runIds = runs.map((run) => run.id);

    const lines = runIds.length
      ? await db
          .select({
            cppCents: payrollLines.cppCents,
            eiCents: payrollLines.eiCents,
            federalTaxCents: payrollLines.federalTaxCents,
            provincialTaxCents: payrollLines.provincialTaxCents,
          })
          .from(payrollLines)
          .where(inArray(payrollLines.payrollRunId, runIds))
      : [];

    const sums = lines.reduce(
      (acc, line) => ({
        cppCents: acc.cppCents + line.cppCents,
        eiCents: acc.eiCents + line.eiCents,
        federalTaxCents: acc.federalTaxCents + line.federalTaxCents,
        provincialTaxCents: acc.provincialTaxCents + line.provincialTaxCents,
      }),
      { cppCents: 0, eiCents: 0, federalTaxCents: 0, provincialTaxCents: 0 },
    );

    const settled = runs.length > 0 && runs.every((run) => run.status !== 'draft');
    const payrollStatus = settled ? 'approved' : 'pending';

    const remittances: {
      type: string;
      dueDate: string;
      amountCents: number;
      status: string;
    }[] = [];
    if (sums.cppCents > 0) {
      remittances.push({ type: 'cpp', dueDate, amountCents: sums.cppCents, status: payrollStatus });
    }
    if (sums.eiCents > 0) {
      remittances.push({ type: 'ei', dueDate, amountCents: sums.eiCents, status: payrollStatus });
    }
    if (sums.federalTaxCents > 0) {
      remittances.push({
        type: 'federal_tax',
        dueDate,
        amountCents: sums.federalTaxCents,
        status: payrollStatus,
      });
    }
    if (sums.provincialTaxCents > 0) {
      remittances.push({
        type: 'provincial_tax',
        dueDate,
        amountCents: sums.provincialTaxCents,
        status: payrollStatus,
      });
    }

    const reminders = await db
      .select()
      .from(taxReminders)
      .where(
        and(
          eq(taxReminders.organizationId, auth.activeOrg.organizationId),
          gte(taxReminders.dueDate, monthStart),
          lte(taxReminders.dueDate, monthEnd),
        ),
      )
      .orderBy(asc(taxReminders.dueDate));

    let gst: { amountCents: number; dueDate: string } | null = null;
    for (const reminder of reminders) {
      remittances.push({
        type: reminder.type,
        dueDate: reminder.dueDate,
        amountCents: reminder.amountCents,
        status: reminder.status,
      });
      if (!gst && reminder.type.toLowerCase() === 'gst') {
        gst = { amountCents: reminder.amountCents, dueDate: reminder.dueDate };
      }
    }

    return { remittances, gst };
  });

  app.post('/stores/:storeId/tax/reminders', async (request, reply) => {
    const auth = requireRole(request, ['owner']);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreateTaxReminderSchema, request.body);

    const [reminder] = await db
      .insert(taxReminders)
      .values({
        organizationId: auth.activeOrg.organizationId,
        type: input.type,
        dueDate: input.dueDate,
        amountCents: input.amountCents,
      })
      .returning();
    if (!reminder) throw new Error('Failed to create tax reminder');

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'tax_reminder.create',
      entityType: 'tax_reminder',
      entityId: reminder.id,
      metadata: { storeId, type: reminder.type, dueDate: reminder.dueDate },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({
      reminder: {
        id: reminder.id,
        type: reminder.type,
        dueDate: reminder.dueDate,
        amountCents: reminder.amountCents,
        status: reminder.status,
        createdAt: reminder.createdAt.toISOString(),
      },
    });
  });
}
