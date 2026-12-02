import type { FastifyInstance } from 'fastify';
import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sum,
} from 'drizzle-orm';
import { z } from 'zod';
import type { Dashboard } from '@bossai/shared';
import { db } from '../db/client';
import {
  dailySales,
  expenses,
  payrollLines,
  payrollRuns,
  reconciliations,
  shiftSwapRequests,
  skus,
  stores,
  taxReminders,
} from '../db/schema';
import { assertStoreAccess, requireRole } from '../auth/context';
import { addDays, todayInZone } from '../lib/dates';
import { parseInput } from '../lib/errors';
import { resolveRange } from './sales';

const StoreParamsSchema = z.object({ storeId: z.uuid() });

type Alert = Dashboard['alerts'][number];

function zero(value: string | number | null | undefined): number {
  return Number(value ?? 0);
}

function marginPct(netCents: number, revenueCents: number): number {
  if (revenueCents <= 0) return 0;
  return Math.round((netCents / revenueCents) * 10000) / 100;
}

function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  let current = from;
  while (current <= to) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

interface StoreMetrics {
  revenueCents: number;
  expensesCents: number;
  laborCents: number;
  netCents: number;
  marginPct: number;
}

async function storeMetrics(
  organizationId: string,
  storeId: string,
  from: string,
  to: string,
): Promise<StoreMetrics> {
  const [revenue] = await db
    .select({ total: sum(dailySales.grossCents) })
    .from(dailySales)
    .where(
      and(
        eq(dailySales.organizationId, organizationId),
        eq(dailySales.storeId, storeId),
        gte(dailySales.date, from),
        lte(dailySales.date, to),
      ),
    );

  const [expense] = await db
    .select({ total: sum(expenses.amountCents) })
    .from(expenses)
    .where(
      and(
        eq(expenses.organizationId, organizationId),
        eq(expenses.storeId, storeId),
        gte(expenses.date, from),
        lte(expenses.date, to),
      ),
    );

  const [labor] = await db
    .select({ total: sum(payrollLines.grossCents) })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
    .where(
      and(
        eq(payrollRuns.organizationId, organizationId),
        eq(payrollRuns.storeId, storeId),
        lte(payrollRuns.periodStart, to),
        gte(payrollRuns.periodEnd, from),
      ),
    );

  const revenueCents = zero(revenue?.total);
  const expensesCents = zero(expense?.total);
  const laborCents = zero(labor?.total);
  const netCents = revenueCents - expensesCents - laborCents;
  return {
    revenueCents,
    expensesCents,
    laborCents,
    netCents,
    marginPct: marginPct(netCents, revenueCents),
  };
}

async function organizationMetrics(
  organizationId: string,
  from: string,
  to: string,
): Promise<StoreMetrics> {
  const [revenue] = await db
    .select({ total: sum(dailySales.grossCents) })
    .from(dailySales)
    .where(
      and(
        eq(dailySales.organizationId, organizationId),
        gte(dailySales.date, from),
        lte(dailySales.date, to),
      ),
    );

  const [expense] = await db
    .select({ total: sum(expenses.amountCents) })
    .from(expenses)
    .where(
      and(
        eq(expenses.organizationId, organizationId),
        gte(expenses.date, from),
        lte(expenses.date, to),
      ),
    );

  const [labor] = await db
    .select({ total: sum(payrollLines.grossCents) })
    .from(payrollLines)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
    .where(
      and(
        eq(payrollRuns.organizationId, organizationId),
        lte(payrollRuns.periodStart, to),
        gte(payrollRuns.periodEnd, from),
      ),
    );

  const revenueCents = zero(revenue?.total);
  const expensesCents = zero(expense?.total);
  const laborCents = zero(labor?.total);
  const netCents = revenueCents - expensesCents - laborCents;
  return {
    revenueCents,
    expensesCents,
    laborCents,
    netCents,
    marginPct: marginPct(netCents, revenueCents),
  };
}

async function revenueByDay(
  organizationId: string,
  storeIds: string[],
  from: string,
  to: string,
): Promise<Array<{ date: string; cents: number }>> {
  const dates = datesBetween(from, to);
  if (storeIds.length === 0) return dates.map((date) => ({ date, cents: 0 }));

  const rows = await db
    .select({ date: dailySales.date, total: sum(dailySales.grossCents) })
    .from(dailySales)
    .where(
      and(
        eq(dailySales.organizationId, organizationId),
        inArray(dailySales.storeId, storeIds),
        gte(dailySales.date, from),
        lte(dailySales.date, to),
      ),
    )
    .groupBy(dailySales.date);
  const byDate = new Map(rows.map((row) => [row.date, zero(row.total)]));
  return dates.map((date) => ({ date, cents: byDate.get(date) ?? 0 }));
}

async function collectAlerts(params: {
  organizationId: string;
  storeIds: string[];
  from: string;
  to: string;
  includeUnassignedLabor: boolean;
}): Promise<Alert[]> {
  const { organizationId, storeIds, from, to, includeUnassignedLabor } = params;
  const alerts: Alert[] = [];

  if (storeIds.length > 0) {
    const lowStock = await db
      .select({
        id: skus.id,
        name: skus.name,
        unit: skus.unit,
        onHand: skus.onHand,
        safetyStock: skus.safetyStock,
      })
      .from(skus)
      .where(
        and(
          eq(skus.organizationId, organizationId),
          inArray(skus.storeId, storeIds),
          eq(skus.active, true),
          gt(skus.safetyStock, 0),
          lt(skus.onHand, skus.safetyStock),
        ),
      )
      .limit(25);
    for (const sku of lowStock) {
      alerts.push({
        severity: 'warning',
        code: 'low_stock',
        title: `库存偏低：${sku.name}`,
        detail: `现有 ${sku.onHand} ${sku.unit}，安全库存 ${sku.safetyStock} ${sku.unit}`,
      });
    }

    const openReconciliations = await db
      .select({
        id: reconciliations.id,
        date: reconciliations.date,
        unexplainedCents: reconciliations.unexplainedCents,
      })
      .from(reconciliations)
      .where(
        and(
          eq(reconciliations.organizationId, organizationId),
          inArray(reconciliations.storeId, storeIds),
          eq(reconciliations.status, 'open'),
          ne(reconciliations.unexplainedCents, 0),
        ),
      )
      .limit(25);
    for (const reconciliation of openReconciliations) {
      const cents = reconciliation.unexplainedCents;
      alerts.push({
        severity: Math.abs(cents) >= 10_000 ? 'danger' : 'warning',
        code: 'reconciliation_unexplained',
        title: `对账未归因：${reconciliation.date}`,
        detail: `仍有 C$${(Math.abs(cents) / 100).toFixed(2)} 未归因，无法关账`,
      });
    }

    const [pendingSwaps] = await db
      .select({ value: count() })
      .from(shiftSwapRequests)
      .where(
        and(
          eq(shiftSwapRequests.organizationId, organizationId),
          inArray(shiftSwapRequests.storeId, storeIds),
          eq(shiftSwapRequests.status, 'pending'),
        ),
      );
    const pendingSwapCount = zero(pendingSwaps?.value);
    if (pendingSwapCount > 0) {
      alerts.push({
        severity: 'warning',
        code: 'pending_swap',
        title: '有待处理的换班申请',
        detail: `共 ${pendingSwapCount} 个待审批的换班请求`,
      });
    }
  }

  const today = todayInZone();
  const reminderWindowEnd = addDays(today, 30);
  const reminders = await db
    .select({
      id: taxReminders.id,
      type: taxReminders.type,
      dueDate: taxReminders.dueDate,
      amountCents: taxReminders.amountCents,
    })
    .from(taxReminders)
    .where(
      and(
        eq(taxReminders.organizationId, organizationId),
        eq(taxReminders.status, 'pending'),
        or(
          and(gte(taxReminders.dueDate, from), lte(taxReminders.dueDate, to)),
          and(
            gte(taxReminders.dueDate, today),
            lte(taxReminders.dueDate, reminderWindowEnd),
          ),
        ),
      ),
    )
    .limit(25);
  for (const reminder of reminders) {
    alerts.push({
      severity: 'warning',
      code: 'tax_reminder',
      title: `${reminder.type} 申报提醒`,
      detail: `截止 ${reminder.dueDate}，金额 C$${(reminder.amountCents / 100).toFixed(2)}`,
    });
  }

  if (storeIds.length > 0) {
    const laborFilter = includeUnassignedLabor
      ? or(inArray(payrollRuns.storeId, storeIds), isNull(payrollRuns.storeId))
      : inArray(payrollRuns.storeId, storeIds);
    const [laborPresence] = await db
      .select({ value: count() })
      .from(payrollLines)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.payrollRunId))
      .where(
        and(
          eq(payrollRuns.organizationId, organizationId),
          lte(payrollRuns.periodStart, to),
          gte(payrollRuns.periodEnd, from),
          laborFilter,
        ),
      );
    if (zero(laborPresence?.value) === 0) {
      alerts.push({
        severity: 'info',
        code: 'labor_missing',
        title: '工资数据缺失',
        detail: '本期没有工资记录，人工成本按 0 计算，请尽快录入工资单。',
      });
    }
  }

  return alerts;
}

export async function registerInsightRoutes(app: FastifyInstance): Promise<void> {
  app.get('/stores/:storeId/dashboard', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const organizationId = auth.activeOrg.organizationId;
    const { from, to } = resolveRange(request.query, 'month', store.timezone);

    const metrics = await storeMetrics(organizationId, storeId, from, to);
    const byDay = await revenueByDay(organizationId, [storeId], from, to);

    const visibleStores = auth.activeOrg.stores;
    const comparison =
      visibleStores.length > 1
        ? await Promise.all(
            visibleStores.map(async (visible) => {
              const storeMetric = await storeMetrics(
                organizationId,
                visible.id,
                from,
                to,
              );
              return {
                storeId: visible.id,
                name: visible.name,
                revenueCents: storeMetric.revenueCents,
                netCents: storeMetric.netCents,
                marginPct: storeMetric.marginPct,
              };
            }),
          )
        : [];

    const alerts = await collectAlerts({
      organizationId,
      storeIds: [storeId],
      from,
      to,
      includeUnassignedLabor: false,
    });

    const dashboard: Dashboard = {
      scope: { storeId, from, to },
      revenueCents: metrics.revenueCents,
      expensesCents: metrics.expensesCents,
      laborCents: metrics.laborCents,
      netCents: metrics.netCents,
      marginPct: metrics.marginPct,
      revenueByDay: byDay,
      stores: comparison,
      alerts,
    };
    return dashboard;
  });

  app.get('/organizations/overview', async (request) => {
    const auth = requireRole(request, ['owner']);
    const organizationId = auth.activeOrg.organizationId;
    const { from, to } = resolveRange(request.query, 'month');

    const storeRows = await db
      .select({ id: stores.id, name: stores.name })
      .from(stores)
      .where(eq(stores.organizationId, organizationId))
      .orderBy(asc(stores.name));
    const storeIds = storeRows.map((row) => row.id);

    const metrics = await organizationMetrics(organizationId, from, to);
    const byDay = await revenueByDay(organizationId, storeIds, from, to);
    const comparison = await Promise.all(
      storeRows.map(async (store) => {
        const storeMetric = await storeMetrics(
          organizationId,
          store.id,
          from,
          to,
        );
        return {
          storeId: store.id,
          name: store.name,
          revenueCents: storeMetric.revenueCents,
          netCents: storeMetric.netCents,
          marginPct: storeMetric.marginPct,
        };
      }),
    );
    const alerts = await collectAlerts({
      organizationId,
      storeIds,
      from,
      to,
      includeUnassignedLabor: true,
    });

    const dashboard: Dashboard = {
      scope: { storeId: null, from, to },
      revenueCents: metrics.revenueCents,
      expensesCents: metrics.expensesCents,
      laborCents: metrics.laborCents,
      netCents: metrics.netCents,
      marginPct: metrics.marginPct,
      revenueByDay: byDay,
      stores: comparison,
      alerts,
    };
    return dashboard;
  });
}
