import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ALBERTA_DEFAULT_POLICY,
  expiryRisk,
  findReplacementCandidates,
  suggestReorder,
  type StaffProfile,
} from '@bossai/shared';
import type { AuthContext } from '../auth/context';
import { db } from '../db/client';
import {
  chatMessages,
  dailySales,
  expenses,
  payables,
  payrollLines,
  payrollRuns,
  purchaseOrderLines,
  purchaseOrders,
  reconciliations,
  scheduleRules,
  shiftSwapRequests,
  shifts,
  skus,
  staff,
  suppliers,
  tasks,
  taxReminders,
  aiProposals,
} from '../db/schema';
import { addDays, todayInZone } from '../lib/dates';
import { Errors } from '../lib/errors';
import { recordAudit } from './audit';

export interface ToolContext {
  auth: AuthContext;
  threadId: string;
  storeId: string | null;
  ip: string | null;
  requestId: string;
}

export interface ToolResult {
  result: unknown;
  proposalId?: string;
}

const ReadOverviewInput = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

function scopedStoreIds(ctx: ToolContext): string[] {
  const ids = ctx.storeId
    ? [ctx.storeId]
    : ctx.auth.activeOrg.stores.map((s) => s.id);
  for (const id of ids) {
    if (!ctx.auth.activeOrg.stores.some((s) => s.id === id)) {
      throw Errors.forbidden('没有该门店的访问权限');
    }
  }
  return ids;
}

function resolveStore(ctx: ToolContext, storeId?: string): string {
  const id = storeId ?? ctx.storeId ?? ctx.auth.activeOrg.stores[0]?.id;
  if (!id) throw Errors.badRequest('请先选择门店');
  if (!ctx.auth.activeOrg.stores.some((s) => s.id === id)) {
    throw Errors.forbidden('没有该门店的访问权限');
  }
  return id;
}

async function overview(ctx: ToolContext, raw: unknown) {
  const input = ReadOverviewInput.parse(raw);
  const today = todayInZone();
  const from = input.from ?? addDays(today, -6);
  const to = input.to ?? today;
  const storeIds = scopedStoreIds(ctx);
  if (storeIds.length === 0) {
    return {
      from,
      to,
      storeScope: '无可用门店',
      revenueCents: 0,
      expensesCents: 0,
      laborCents: 0,
      netCents: 0,
      marginPct: 0,
      revenueByDay: [],
      note: 'No accessible stores.',
    };
  }

  const [salesRows, expenseRows, laborRows] = await Promise.all([
    db
      .select({ storeId: dailySales.storeId, gross: dailySales.grossCents, fees: dailySales.feesCents, date: dailySales.date })
      .from(dailySales)
      .where(
        and(
          eq(dailySales.organizationId, ctx.auth.activeOrg.organizationId),
          inArray(dailySales.storeId, storeIds),
          gte(dailySales.date, from),
          lte(dailySales.date, to),
        ),
      ),
    db
      .select({ amount: expenses.amountCents })
      .from(expenses)
      .where(
        and(
          eq(expenses.organizationId, ctx.auth.activeOrg.organizationId),
          inArray(expenses.storeId, storeIds),
          gte(expenses.date, from),
          lte(expenses.date, to),
        ),
      ),
    db
      .select({ gross: payrollLines.grossCents })
      .from(payrollLines)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
      .where(
        and(
          eq(payrollRuns.organizationId, ctx.auth.activeOrg.organizationId),
          or(isNull(payrollRuns.storeId), inArray(payrollRuns.storeId, storeIds)),
          gte(payrollRuns.periodStart, from),
          lte(payrollRuns.periodEnd, to),
        ),
      ),
  ]);

  const revenueCents = salesRows.reduce((a, r) => a + r.gross, 0);
  const expensesCents = expenseRows.reduce((a, r) => a + r.amount, 0);
  const laborCents = laborRows.reduce((a, r) => a + r.gross, 0);
  const netCents = revenueCents - expensesCents - laborCents;
  const byDay = new Map<string, number>();
  for (const row of salesRows) {
    byDay.set(row.date, (byDay.get(row.date) ?? 0) + row.gross);
  }

  return {
    from,
    to,
    storeScope: ctx.storeId
      ? ctx.auth.activeOrg.stores.find((s) => s.id === ctx.storeId)?.shortName
      : '全部门店',
    revenueCents,
    expensesCents,
    laborCents,
    netCents,
    marginPct: revenueCents ? Math.round((netCents / revenueCents) * 1000) / 10 : 0,
    revenueByDay: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, cents]) => ({ date, cents })),
    note: 'labor uses recorded payroll runs; expenses only include recorded expenses.',
  };
}

async function lowStock(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional() }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const rows = await db
    .select()
    .from(skus)
    .where(
      and(
        eq(skus.organizationId, ctx.auth.activeOrg.organizationId),
        eq(skus.storeId, storeId),
        eq(skus.active, true),
      ),
    );
  const today = todayInZone();
  const items = rows
    .map((sku) => {
      const reorder = suggestReorder({
        onHand: sku.onHand,
        incoming: 0,
        safetyStock: sku.safetyStock,
        dailyForecast: sku.dailyUsage,
        leadTimeDays: 2,
      });
      const expiry = expiryRisk(sku.expiryDate, today, sku.onHand, sku.dailyUsage);
      return {
        skuId: sku.id,
        name: sku.name,
        unit: sku.unit,
        onHand: sku.onHand,
        safetyStock: sku.safetyStock,
        dailyUsage: sku.dailyUsage,
        needsReorder: reorder.needsReorder,
        suggestedQuantity: reorder.suggestedQuantity,
        reason: reorder.reason,
        expiryLevel: expiry.level,
        expiryMessage: expiry.message,
      };
    })
    .filter((i) => i.needsReorder || i.expiryLevel !== 'ok');
  return { storeId, items };
}

async function listShifts(ctx: ToolContext, raw: unknown) {
  const input = z
    .object({ storeId: z.uuid().optional(), from: z.string(), to: z.string() })
    .parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  let ownStaffId: string | null = null;
  if (ctx.auth.activeOrg.role === 'staff') {
    const [own] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.userId, ctx.auth.user.id),
          eq(staff.organizationId, ctx.auth.activeOrg.organizationId),
          eq(staff.active, true),
        ),
      )
      .limit(1);
    ownStaffId = own?.id ?? null;
    if (!ownStaffId) return { storeId, shifts: [] };
  }
  const rows = await db
    .select({
      id: shifts.id,
      date: shifts.date,
      start: shifts.startTime,
      end: shifts.endTime,
      status: shifts.status,
      staffName: staff.name,
    })
    .from(shifts)
    .innerJoin(staff, eq(staff.id, shifts.staffId))
    .where(
      and(
        eq(shifts.organizationId, ctx.auth.activeOrg.organizationId),
        eq(shifts.storeId, storeId),
        ownStaffId ? eq(shifts.staffId, ownStaffId) : sql`true`,
        gte(shifts.date, input.from),
        lte(shifts.date, input.to),
      ),
    )
    .orderBy(shifts.date, shifts.startTime);
  return { storeId, shifts: rows };
}

async function replacements(ctx: ToolContext, raw: unknown) {
  const input = z.object({ shiftId: z.uuid() }).parse(raw);
  const [shift] = await db
    .select()
    .from(shifts)
    .where(
      and(
        eq(shifts.id, input.shiftId),
        eq(shifts.organizationId, ctx.auth.activeOrg.organizationId),
      ),
    )
    .limit(1);
  if (!shift) throw Errors.notFound('班次不存在');
  if (!ctx.auth.activeOrg.stores.some((s) => s.id === shift.storeId)) {
    throw Errors.forbidden('没有该门店的访问权限');
  }
  const [staffRows, shiftRows, [rules]] = await Promise.all([
    db.select().from(staff).where(and(eq(staff.storeId, shift.storeId), eq(staff.active, true))),
    db.select().from(shifts).where(eq(shifts.storeId, shift.storeId)),
    db.select().from(scheduleRules).where(eq(scheduleRules.storeId, shift.storeId)).limit(1),
  ]);
  const profiles: StaffProfile[] = staffRows.map((s) => ({
    id: s.id,
    name: s.name,
    certifications: s.certifications,
    availability: s.availability,
    isMinor: s.isMinor,
  }));
  const policy = rules
    ? {
        ...ALBERTA_DEFAULT_POLICY,
        minRestHours: rules.minRestHours,
        weeklyOvertimeHours: rules.weeklyOvertimeHours,
        dailyOvertimeHours: rules.dailyOvertimeHours,
        maxWeeklyHours: rules.maxWeeklyHours,
        maxConsecutiveDays: rules.maxConsecutiveDays,
        requiredCertifications: rules.requiredCertifications,
        minorRestriction: { earliestStart: rules.minorEarliestStart, latestEnd: rules.minorLatestEnd },
      }
    : ALBERTA_DEFAULT_POLICY;
  return {
    shift: { id: shift.id, date: shift.date, start: shift.startTime, end: shift.endTime },
    candidates: findReplacementCandidates(
      {
        id: shift.id,
        staffId: shift.staffId,
        date: shift.date,
        start: shift.startTime,
        end: shift.endTime,
      },
      shiftRows.map((s) => ({
        id: s.id,
        staffId: s.staffId,
        date: s.date,
        start: s.startTime,
        end: s.endTime,
      })),
      profiles,
      policy,
    ),
  };
}

async function getReconciliation(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional(), date: z.string() }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const [run] = await db
    .select()
    .from(reconciliations)
    .where(
      and(
        eq(reconciliations.organizationId, ctx.auth.activeOrg.organizationId),
        eq(reconciliations.storeId, storeId),
        eq(reconciliations.date, input.date),
      ),
    )
    .limit(1);
  return run ?? { message: '该日期还没有对账记录' };
}

async function listPayables(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional(), unpaidOnly: z.boolean().default(true) }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const rows = await db
    .select({
      id: payables.id,
      supplier: suppliers.name,
      amountCents: payables.amountCents,
      dueDate: payables.dueDate,
      paidAt: payables.paidAt,
      earlyDiscountCents: payables.earlyDiscountCents,
    })
    .from(payables)
    .innerJoin(suppliers, eq(suppliers.id, payables.supplierId))
    .where(
      and(
        eq(payables.organizationId, ctx.auth.activeOrg.organizationId),
        eq(payables.storeId, storeId),
        input.unpaidOnly ? sql`${payables.paidAt} is null` : sql`true`,
      ),
    )
    .orderBy(payables.dueDate);
  return { storeId, payables: rows };
}

async function payrollSummary(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional(), year: z.number().optional() }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const runs = await db
    .select()
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.organizationId, ctx.auth.activeOrg.organizationId),
        or(eq(payrollRuns.storeId, storeId), isNull(payrollRuns.storeId)),
        input.year ? eq(payrollRuns.taxYear, input.year) : sql`true`,
      ),
    )
    .orderBy(desc(payrollRuns.periodEnd))
    .limit(6);
  const reminders = await db
    .select()
    .from(taxReminders)
    .where(eq(taxReminders.organizationId, ctx.auth.activeOrg.organizationId))
    .orderBy(taxReminders.dueDate)
    .limit(10);
  return { storeId, payrollRuns: runs, taxReminders: reminders };
}

async function listTasks(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional(), openOnly: z.boolean().default(true) }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  let ownStaffId: string | null = null;
  if (ctx.auth.activeOrg.role === 'staff') {
    const [own] = await db
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.userId, ctx.auth.user.id),
          eq(staff.organizationId, ctx.auth.activeOrg.organizationId),
          eq(staff.active, true),
        ),
      )
      .limit(1);
    ownStaffId = own?.id ?? null;
    if (!ownStaffId) return { storeId, tasks: [] };
  }
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      kind: tasks.kind,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      assignee: staff.name,
    })
    .from(tasks)
    .leftJoin(staff, eq(staff.id, tasks.assigneeStaffId))
    .where(
      and(
        eq(tasks.organizationId, ctx.auth.activeOrg.organizationId),
        eq(tasks.storeId, storeId),
        ownStaffId ? eq(tasks.assigneeStaffId, ownStaffId) : sql`true`,
        input.openOnly ? sql`${tasks.completedAt} is null` : sql`true`,
      ),
    )
    .orderBy(tasks.dueAt);
  return { storeId, tasks: rows };
}

async function summarizeChat(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional() }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const rows = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.storeId, storeId), eq(chatMessages.organizationId, ctx.auth.activeOrg.organizationId)))
    .orderBy(desc(chatMessages.createdAt))
    .limit(30);
  return { storeId, messages: rows.reverse().map((m) => ({ from: m.senderName, text: m.body, at: m.createdAt })) };
}

async function createProposal(
  ctx: ToolContext,
  type: string,
  summary: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const [row] = await db
    .insert(aiProposals)
    .values({
      organizationId: ctx.auth.activeOrg.organizationId,
      threadId: ctx.threadId,
      type,
      summary,
      payload,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    })
    .returning({ id: aiProposals.id });
  if (!row) throw new Error('failed to create proposal');
  return row.id;
}

async function proposeSwap(ctx: ToolContext, raw: unknown) {
  const input = z
    .object({ swapId: z.uuid(), decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional() })
    .parse(raw);
  const [swap] = await db
    .select()
    .from(shiftSwapRequests)
    .where(
      and(
        eq(shiftSwapRequests.id, input.swapId),
        eq(shiftSwapRequests.organizationId, ctx.auth.activeOrg.organizationId),
      ),
    )
    .limit(1);
  if (!swap) throw Errors.notFound('换班申请不存在');
  if (!ctx.auth.activeOrg.stores.some((s) => s.id === swap.storeId)) {
    throw Errors.forbidden('没有该门店的访问权限');
  }
  const proposalId = await createProposal(
    ctx,
    'swap_decision',
    input.decision === 'approved' ? '批准换班并通知员工' : '拒绝换班申请',
    { swapId: input.swapId, decision: input.decision, note: input.note ?? null },
  );
  return { proposalId, requiresConfirmation: true };
}

async function proposePublish(ctx: ToolContext, raw: unknown) {
  const input = z.object({ storeId: z.uuid().optional(), from: z.string(), to: z.string() }).parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const proposalId = await createProposal(ctx, 'publish_schedule', `发布 ${input.from} 至 ${input.to} 班表`, {
    storeId,
    from: input.from,
    to: input.to,
  });
  return { proposalId, requiresConfirmation: true };
}

async function proposePurchase(ctx: ToolContext, raw: unknown) {
  const input = z
    .object({
      storeId: z.uuid().optional(),
      supplierId: z.uuid(),
      taxRatePct: z.number().min(0).max(30).default(5),
      lines: z
        .array(z.object({ skuId: z.uuid(), qty: z.number().positive(), unitCostCents: z.number().int().nonnegative() }))
        .min(1)
        .max(50),
    })
    .parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const proposalId = await createProposal(ctx, 'purchase_order', `生成采购单（${input.lines.length} 个品项）`, {
    storeId,
    supplierId: input.supplierId,
    taxRatePct: input.taxRatePct,
    lines: input.lines,
  });
  return { proposalId, requiresConfirmation: true };
}

async function proposePay(ctx: ToolContext, raw: unknown) {
  const input = z
    .object({ payableIds: z.array(z.uuid()).min(1).max(50), method: z.enum(['eft', 'card', 'cash', 'other']).default('eft') })
    .parse(raw);
  const proposalId = await createProposal(ctx, 'pay_payables', `支付 ${input.payableIds.length} 笔应付账款`, {
    payableIds: input.payableIds,
    method: input.method,
  });
  return { proposalId, requiresConfirmation: true };
}

async function proposeTask(ctx: ToolContext, raw: unknown) {
  const input = z
    .object({
      storeId: z.uuid().optional(),
      title: z.string().min(1).max(200),
      kind: z.enum(['prep', 'cleaning', 'count', 'expiry', 'other']),
      assigneeStaffId: z.uuid().nullable().optional(),
      dueAt: z.string().optional(),
    })
    .parse(raw);
  const storeId = resolveStore(ctx, input.storeId);
  const proposalId = await createProposal(ctx, 'create_task', `创建任务：${input.title}`, {
    storeId,
    title: input.title,
    kind: input.kind,
    assigneeStaffId: input.assigneeStaffId ?? null,
    dueAt: input.dueAt ?? null,
  });
  return { proposalId, requiresConfirmation: true };
}

const TOOL_RUNNERS: Record<string, (ctx: ToolContext, raw: unknown) => Promise<unknown>> = {
  get_business_overview: overview,
  list_low_stock: lowStock,
  list_shifts: listShifts,
  find_shift_replacements: replacements,
  get_reconciliation: getReconciliation,
  list_payables: listPayables,
  get_payroll_summary: payrollSummary,
  list_tasks: listTasks,
  summarize_chat: summarizeChat,
  propose_swap_decision: proposeSwap,
  propose_publish_schedule: proposePublish,
  propose_purchase_order: proposePurchase,
  propose_pay_payables: proposePay,
  propose_create_task: proposeTask,
};

const STAFF_ALLOWED_TOOLS = new Set([
  'list_shifts',
  'list_tasks',
  'summarize_chat',
  'propose_create_task',
]);

export async function executeTool(
  ctx: ToolContext,
  name: string,
  input: unknown,
): Promise<ToolResult> {
  const runner = TOOL_RUNNERS[name];
  if (!runner) {
    return { result: { error: `Unknown tool: ${name}` } };
  }
  if (ctx.auth.activeOrg.role === 'staff' && !STAFF_ALLOWED_TOOLS.has(name)) {
    return { result: { error: '当前角色无权访问该数据' } };
  }
  const result = await runner(ctx, input);
  return {
    result,
    proposalId:
      result && typeof result === 'object' && 'proposalId' in result
        ? String((result as { proposalId: string }).proposalId)
        : undefined,
  };
}

export interface ProposalRow {
  id: string;
  organizationId: string;
  threadId: string;
  type: string;
  summary: string;
  payload: Record<string, unknown>;
  status: string;
  expiresAt: Date;
}

export async function executeProposal(params: {
  proposal: ProposalRow;
  auth: AuthContext;
  ip: string | null;
  requestId: string;
}): Promise<Record<string, unknown>> {
  const { proposal, auth } = params;
  if (proposal.status !== 'proposed' && proposal.status !== 'confirmed') {
    throw Errors.conflict('该提案已处理或已过期');
  }
  if (proposal.expiresAt.getTime() < Date.now()) {
    throw Errors.conflict('该提案已过期，请重新发起');
  }
  if (proposal.organizationId !== auth.activeOrg.organizationId) {
    throw Errors.forbidden();
  }
  if (auth.activeOrg.role === 'staff' && proposal.type !== 'create_task') {
    throw Errors.forbidden('员工只能确认任务类提案');
  }

  const result = await db.transaction(async (tx) => {
    switch (proposal.type) {
      case 'swap_decision': {
        const payload = z
          .object({ swapId: z.uuid(), decision: z.enum(['approved', 'rejected']), note: z.string().nullable() })
          .parse(proposal.payload);
        const [swap] = await tx
          .select()
          .from(shiftSwapRequests)
          .where(
            and(
              eq(shiftSwapRequests.id, payload.swapId),
              eq(shiftSwapRequests.organizationId, auth.activeOrg.organizationId),
            ),
          )
          .limit(1);
        if (!swap) throw Errors.notFound('换班申请不存在');
        if (!auth.activeOrg.stores.some((s) => s.id === swap.storeId)) {
          throw Errors.forbidden('没有该门店的访问权限');
        }
        await tx
          .update(shiftSwapRequests)
          .set({ status: payload.decision, reviewedBy: auth.user.id, reviewedAt: new Date(), reviewNote: payload.note })
          .where(eq(shiftSwapRequests.id, payload.swapId));
        if (payload.decision === 'approved') {
          await tx
            .update(shifts)
            .set({ staffId: swap.targetStaffId, status: 'published', publishedAt: new Date(), updatedAt: new Date() })
            .where(eq(shifts.id, swap.shiftId));
        }
        return { swapId: payload.swapId, decision: payload.decision };
      }
      case 'publish_schedule': {
        const payload = z.object({ storeId: z.uuid(), from: z.string(), to: z.string() }).parse(proposal.payload);
        if (!auth.activeOrg.stores.some((s) => s.id === payload.storeId)) {
          throw Errors.forbidden('没有该门店的访问权限');
        }
        const updated = await tx
          .update(shifts)
          .set({ status: 'published', publishedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(shifts.organizationId, auth.activeOrg.organizationId),
              eq(shifts.storeId, payload.storeId),
              gte(shifts.date, payload.from),
              lte(shifts.date, payload.to),
            ),
          )
          .returning({ id: shifts.id });
        return { published: updated.length, from: payload.from, to: payload.to };
      }
      case 'purchase_order': {
        const payload = z
          .object({
            storeId: z.uuid(),
            supplierId: z.uuid(),
            taxRatePct: z.number(),
            lines: z.array(z.object({ skuId: z.uuid(), qty: z.number(), unitCostCents: z.number().int() })),
          })
          .parse(proposal.payload);
        if (!auth.activeOrg.stores.some((s) => s.id === payload.storeId)) {
          throw Errors.forbidden('没有该门店的访问权限');
        }
        const [supplier] = await tx
          .select()
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, payload.supplierId),
              eq(suppliers.organizationId, auth.activeOrg.organizationId),
              eq(suppliers.active, true),
            ),
          )
          .limit(1);
        if (!supplier) throw Errors.notFound('供应商不存在');
        const skuRows = await tx
          .select()
          .from(skus)
          .where(
            and(
              eq(skus.organizationId, auth.activeOrg.organizationId),
              eq(skus.storeId, payload.storeId),
              inArray(
                skus.id,
                payload.lines.map((l) => l.skuId),
              ),
            ),
          );
        const skuMap = new Map(skuRows.map((s) => [s.id, s]));
        const subtotal = payload.lines.reduce((a, l) => a + Math.round(l.qty * l.unitCostCents), 0);
        const tax = Math.round(subtotal * (payload.taxRatePct / 100));
        const number = `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;
        const [po] = await tx
          .insert(purchaseOrders)
          .values({
            organizationId: auth.activeOrg.organizationId,
            storeId: payload.storeId,
            supplierId: payload.supplierId,
            number,
            status: 'draft',
            subtotalCents: subtotal,
            taxCents: tax,
            totalCents: subtotal + tax,
            createdBy: auth.user.id,
          })
          .returning();
        if (!po) throw new Error('failed to create purchase order');
        for (const line of payload.lines) {
          const sku = skuMap.get(line.skuId);
          if (!sku) throw Errors.badRequest('采购单包含不属于该门店的 SKU');
          await tx.insert(purchaseOrderLines).values({
            purchaseOrderId: po.id,
            skuId: line.skuId,
            qty: line.qty,
            unit: sku.unit,
            unitCostCents: line.unitCostCents,
          });
        }
        return { purchaseOrderId: po.id, number: po.number, totalCents: po.totalCents };
      }
      case 'pay_payables': {
        const payload = z
          .object({ payableIds: z.array(z.uuid()).min(1), method: z.enum(['eft', 'card', 'cash', 'other']) })
          .parse(proposal.payload);
        const payableRows = await tx
          .select({ id: payables.id, storeId: payables.storeId })
          .from(payables)
          .where(
            and(
              eq(payables.organizationId, auth.activeOrg.organizationId),
              inArray(payables.id, payload.payableIds),
            ),
          );
        if (payableRows.length !== payload.payableIds.length) {
          throw Errors.conflict('部分应付账款不存在，请刷新后重试');
        }
        if (!payableRows.every((p) => auth.activeOrg.stores.some((s) => s.id === p.storeId))) {
          throw Errors.forbidden('没有部分门店的访问权限');
        }
        const updated = await tx
          .update(payables)
          .set({ paidAt: new Date(), paymentMethod: payload.method })
          .where(
            and(
              eq(payables.organizationId, auth.activeOrg.organizationId),
              inArray(payables.id, payload.payableIds),
              sql`${payables.paidAt} is null`,
            ),
          )
          .returning({ id: payables.id, amountCents: payables.amountCents });
        if (updated.length !== payload.payableIds.length) {
          throw Errors.conflict('部分应付账款不存在或已支付，请刷新后重试');
        }
        return { paid: updated.length, totalCents: updated.reduce((a, p) => a + p.amountCents, 0) };
      }
      case 'create_task': {
        const payload = z
          .object({
            storeId: z.uuid(),
            title: z.string(),
            kind: z.enum(['prep', 'cleaning', 'count', 'expiry', 'other']),
            assigneeStaffId: z.uuid().nullable(),
            dueAt: z.string().nullable(),
          })
          .parse(proposal.payload);
        if (!auth.activeOrg.stores.some((s) => s.id === payload.storeId)) {
          throw Errors.forbidden('没有该门店的访问权限');
        }
        if (payload.assigneeStaffId) {
          const [assignee] = await tx
            .select({ id: staff.id })
            .from(staff)
            .where(
              and(
                eq(staff.id, payload.assigneeStaffId),
                eq(staff.organizationId, auth.activeOrg.organizationId),
                eq(staff.storeId, payload.storeId),
                eq(staff.active, true),
              ),
            )
            .limit(1);
          if (!assignee) throw Errors.badRequest('任务负责人不属于该门店');
        }
        const [task] = await tx
          .insert(tasks)
          .values({
            organizationId: auth.activeOrg.organizationId,
            storeId: payload.storeId,
            title: payload.title,
            kind: payload.kind,
            assigneeStaffId: payload.assigneeStaffId,
            dueAt: payload.dueAt ? new Date(payload.dueAt) : null,
            createdBy: auth.user.id,
          })
          .returning();
        return { taskId: task?.id };
      }
      default:
        throw Errors.badRequest('未知的提案类型');
    }
  });

  await db
    .update(aiProposals)
    .set({
      status: 'executed',
      confirmedBy: auth.user.id,
      executedAt: new Date(),
      result,
    })
    .where(eq(aiProposals.id, proposal.id));

  await recordAudit({
    organizationId: auth.activeOrg.organizationId,
    actorUserId: auth.user.id,
    action: `assistant.proposal.${proposal.type}`,
    entityType: 'ai_proposal',
    entityId: proposal.id,
    metadata: result,
    ip: params.ip,
    requestId: params.requestId,
  });

  return result;
}

export function toolDefinitions() {
  const store = { type: 'string', description: '门店 ID；省略则使用当前门店' };
  return [
    {
      name: 'get_business_overview',
      description: '读取指定日期范围的营收、支出、人工与净利（加元分），以及按日营收。数字来自数据库。',
      input_schema: {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' } },
        additionalProperties: false,
      },
    },
    {
      name: 'list_low_stock',
      description: '列出低于安全库存或临期的 SKU，并给出补货建议。',
      input_schema: { type: 'object', properties: { storeId: store }, additionalProperties: false },
    },
    {
      name: 'list_shifts',
      description: '读取门店在日期范围内的班表。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, from: { type: 'string' }, to: { type: 'string' } },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    {
      name: 'find_shift_replacements',
      description: '为某个班次查找合规的顶班候选人，并说明阻塞原因。',
      input_schema: {
        type: 'object',
        properties: { shiftId: { type: 'string' } },
        required: ['shiftId'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_reconciliation',
      description: '读取某门店某天的对账记录与差额。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, date: { type: 'string' } },
        required: ['date'],
        additionalProperties: false,
      },
    },
    {
      name: 'list_payables',
      description: '读取应付账款（默认仅未付）。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, unpaidOnly: { type: 'boolean' } },
        additionalProperties: false,
      },
    },
    {
      name: 'get_payroll_summary',
      description: '读取工资单运行记录与税务提醒。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, year: { type: 'number' } },
        additionalProperties: false,
      },
    },
    {
      name: 'list_tasks',
      description: '读取门店任务。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, openOnly: { type: 'boolean' } },
        additionalProperties: false,
      },
    },
    {
      name: 'summarize_chat',
      description: '读取门店群聊最近消息，用于总结待办。',
      input_schema: { type: 'object', properties: { storeId: store }, additionalProperties: false },
    },
    {
      name: 'propose_swap_decision',
      description: '创建换班审批提案。批准/拒绝都不会立即执行，必须等用户确认。',
      input_schema: {
        type: 'object',
        properties: {
          swapId: { type: 'string' },
          decision: { type: 'string', enum: ['approved', 'rejected'] },
          note: { type: 'string' },
        },
        required: ['swapId', 'decision'],
        additionalProperties: false,
      },
    },
    {
      name: 'propose_publish_schedule',
      description: '创建发布班表提案（需要用户确认后才发布）。',
      input_schema: {
        type: 'object',
        properties: { storeId: store, from: { type: 'string' }, to: { type: 'string' } },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    {
      name: 'propose_purchase_order',
      description: '创建采购单提案（需要用户确认后才写入）。',
      input_schema: {
        type: 'object',
        properties: {
          storeId: store,
          supplierId: { type: 'string' },
          taxRatePct: { type: 'number' },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                skuId: { type: 'string' },
                qty: { type: 'number' },
                unitCostCents: { type: 'number' },
              },
              required: ['skuId', 'qty', 'unitCostCents'],
              additionalProperties: false,
            },
          },
        },
        required: ['supplierId', 'lines'],
        additionalProperties: false,
      },
    },
    {
      name: 'propose_pay_payables',
      description: '创建付款提案（需要用户确认后才标记已付）。',
      input_schema: {
        type: 'object',
        properties: {
          payableIds: { type: 'array', items: { type: 'string' } },
          method: { type: 'string', enum: ['eft', 'card', 'cash', 'other'] },
        },
        required: ['payableIds'],
        additionalProperties: false,
      },
    },
    {
      name: 'propose_create_task',
      description: '创建任务提案（需要用户确认后才写入）。',
      input_schema: {
        type: 'object',
        properties: {
          storeId: store,
          title: { type: 'string' },
          kind: { type: 'string', enum: ['prep', 'cleaning', 'count', 'expiry', 'other'] },
          assigneeStaffId: { type: 'string' },
          dueAt: { type: 'string' },
        },
        required: ['title', 'kind'],
        additionalProperties: false,
      },
    },
  ];
}
