import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  authHeaders,
  createTestApp,
  get,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';
import { db } from '../db/client';
import {
  memberships,
  payrollLines,
  payrollRuns,
  shiftSwapRequests,
  shifts,
  skus,
  staff,
  taxReminders,
} from '../db/schema';
import { addDays, todayInZone } from '../lib/dates';

async function addPayrollLine(
  session: TestSession,
  date: string,
  grossCents: number,
): Promise<void> {
  const [worker] = await db
    .insert(staff)
    .values({
      organizationId: session.orgId,
      storeId: session.storeId,
      name: '工资测试员工',
    })
    .returning();
  if (!worker) throw new Error('failed to insert staff');
  const [run] = await db
    .insert(payrollRuns)
    .values({
      organizationId: session.orgId,
      storeId: session.storeId,
      periodStart: date,
      periodEnd: date,
      taxYear: 2026,
      totals: { grossCents, deductionsCents: 0, netCents: grossCents },
    })
    .returning();
  if (!run) throw new Error('failed to insert payroll run');
  await db.insert(payrollLines).values({
    payrollRunId: run.id,
    staffId: worker.id,
    hours: 10,
    grossCents,
    cppCents: 0,
    eiCents: 0,
    federalTaxCents: 0,
    provincialTaxCents: 0,
    netCents: grossCents,
    warnings: [],
  });
}

describe('insights dashboard and organization overview', () => {
  let app: FastifyInstance;
  let session: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    session = await registerOwner(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('computes revenue, net and margin from real data', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [
        { channel: 'pos_card', grossCents: 10000, feesCents: 1000, externalId: 'd-1' },
        { channel: 'pos_cash', grossCents: 5000, feesCents: 0, externalId: 'd-2' },
      ],
    });
    await post(app, `/api/v1/stores/${session.storeId}/expenses`, session, {
      date,
      category: 'food',
      amountCents: 2000,
    });

    const response = await get(
      app,
      `/api/v1/stores/${session.storeId}/dashboard?from=${date}&to=${date}`,
      session,
    );
    expect(response.statusCode).toBe(200);
    const dashboard = response.json() as {
      scope: { storeId: string | null; from: string; to: string };
      revenueCents: number;
      expensesCents: number;
      laborCents: number;
      netCents: number;
      marginPct: number;
      revenueByDay: Array<{ date: string; cents: number }>;
      stores: Array<{ storeId: string }>;
      alerts: Array<{ code: string; severity: string }>;
    };
    expect(dashboard.scope.storeId).toBe(session.storeId);
    expect(dashboard.revenueCents).toBe(15000);
    expect(dashboard.expensesCents).toBe(2000);
    expect(dashboard.laborCents).toBe(0);
    expect(dashboard.netCents).toBe(13000);
    expect(dashboard.marginPct).toBe(86.67);
    expect(dashboard.revenueByDay).toEqual([{ date, cents: 15000 }]);
    expect(dashboard.stores).toEqual([]);
    expect(dashboard.alerts.map((alert) => alert.code)).toContain('labor_missing');
  });

  it('includes payroll labor and drops the missing-labor alert', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [{ channel: 'pos_cash', grossCents: 15000, feesCents: 0, externalId: 'p-1' }],
    });
    await post(app, `/api/v1/stores/${session.storeId}/expenses`, session, {
      date,
      category: 'rent',
      amountCents: 2000,
    });
    await addPayrollLine(session, date, 3000);

    const response = await get(
      app,
      `/api/v1/stores/${session.storeId}/dashboard?from=${date}&to=${date}`,
      session,
    );
    const dashboard = response.json() as {
      revenueCents: number;
      expensesCents: number;
      laborCents: number;
      netCents: number;
      marginPct: number;
      alerts: Array<{ code: string }>;
    };
    expect(dashboard.revenueCents).toBe(15000);
    expect(dashboard.expensesCents).toBe(2000);
    expect(dashboard.laborCents).toBe(3000);
    expect(dashboard.netCents).toBe(10000);
    expect(dashboard.marginPct).toBe(66.67);
    expect(dashboard.alerts.map((alert) => alert.code)).not.toContain('labor_missing');
  });

  it('raises low stock, reconciliation, swap and tax alerts', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [{ channel: 'pos_card', grossCents: 10000, feesCents: 0, externalId: 'a-1' }],
    });
    const recon = await post(
      app,
      `/api/v1/stores/${session.storeId}/reconciliations`,
      session,
      { date },
    );
    const reconciliationId = recon.json().reconciliation.id as string;
    const corrected = await app.inject({
      method: 'PATCH',
      url: `/api/v1/reconciliations/${reconciliationId}/items/pos_card`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: {
        channel: 'pos_card',
        correctedActualCents: 9000,
        reason: '银行到账少了',
      },
    });
    expect(corrected.statusCode).toBe(200);

    await db.insert(skus).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      name: '鲜奶',
      category: 'ingredient',
      unit: 'L',
      onHand: 1,
      safetyStock: 5,
      unitCostCents: 300,
      dailyUsage: 1,
    });

    await db.insert(taxReminders).values({
      organizationId: session.orgId,
      type: 'GST',
      dueDate: addDays(date, 5),
      amountCents: 12400,
      status: 'pending',
    });

    const [worker] = await db
      .insert(staff)
      .values({
        organizationId: session.orgId,
        storeId: session.storeId,
        name: '换班员工',
      })
      .returning();
    if (!worker) throw new Error('failed to insert staff');
    const [shift] = await db
      .insert(shifts)
      .values({
        organizationId: session.orgId,
        storeId: session.storeId,
        staffId: worker.id,
        date,
        startTime: '09:00',
        endTime: '17:00',
      })
      .returning();
    if (!shift) throw new Error('failed to insert shift');
    await db.insert(shiftSwapRequests).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      shiftId: shift.id,
      requestedByStaffId: worker.id,
      targetStaffId: worker.id,
      reason: '需要调班',
      compliance: { eligible: true, blockers: [], reasons: [] },
    });

    const response = await get(
      app,
      `/api/v1/stores/${session.storeId}/dashboard?from=${date}&to=${date}`,
      session,
    );
    expect(response.statusCode).toBe(200);
    const codes = (response.json().alerts as Array<{ code: string }>).map(
      (alert) => alert.code,
    );
    expect(codes).toContain('low_stock');
    expect(codes).toContain('reconciliation_unexplained');
    expect(codes).toContain('pending_swap');
    expect(codes).toContain('tax_reminder');
  });

  it('aggregates an owner-only organization overview with per-store rows', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [{ channel: 'pos_cash', grossCents: 10000, feesCents: 0, externalId: 'o-1' }],
    });
    await post(app, `/api/v1/stores/${session.storeId}/expenses`, session, {
      date,
      category: 'food',
      amountCents: 1000,
    });

    const createdStore = await app.inject({
      method: 'POST',
      url: '/api/v1/stores',
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { name: '西茂店', shortName: '西茂', timezone: 'America/Edmonton' },
    });
    expect(createdStore.statusCode).toBe(201);
    const storeId2 = createdStore.json().store.id as string;

    await post(app, `/api/v1/stores/${storeId2}/sales/import`, session, {
      date,
      rows: [{ channel: 'pos_cash', grossCents: 5000, feesCents: 0, externalId: 'o-2' }],
    });
    await post(app, `/api/v1/stores/${storeId2}/expenses`, session, {
      date,
      category: 'rent',
      amountCents: 2000,
    });

    const response = await get(
      app,
      `/api/v1/organizations/overview?from=${date}&to=${date}`,
      session,
    );
    expect(response.statusCode).toBe(200);
    const overview = response.json() as {
      scope: { storeId: string | null };
      revenueCents: number;
      expensesCents: number;
      laborCents: number;
      netCents: number;
      marginPct: number;
      revenueByDay: Array<{ date: string; cents: number }>;
      stores: Array<{
        storeId: string;
        name: string;
        revenueCents: number;
        netCents: number;
        marginPct: number;
      }>;
      alerts: Array<{ code: string }>;
    };
    expect(overview.scope.storeId).toBeNull();
    expect(overview.revenueCents).toBe(15000);
    expect(overview.expensesCents).toBe(3000);
    expect(overview.laborCents).toBe(0);
    expect(overview.netCents).toBe(12000);
    expect(overview.marginPct).toBe(80);
    expect(overview.revenueByDay).toEqual([{ date, cents: 15000 }]);
    expect(overview.stores).toHaveLength(2);

    const firstStore = overview.stores.find((store) => store.storeId === session.storeId);
    expect(firstStore?.revenueCents).toBe(10000);
    expect(firstStore?.netCents).toBe(9000);
    expect(firstStore?.marginPct).toBe(90);

    const secondStore = overview.stores.find((store) => store.storeId === storeId2);
    expect(secondStore?.revenueCents).toBe(5000);
    expect(secondStore?.netCents).toBe(3000);
    expect(secondStore?.marginPct).toBe(60);

    // Owners only: keep the manager associated with the store so the store
    // header passes, then verify the role gate rejects the overview.
    await db
      .update(memberships)
      .set({ role: 'manager', storeId: session.storeId })
      .where(eq(memberships.userId, session.userId));
    const manager = await get(
      app,
      `/api/v1/organizations/overview?from=${date}&to=${date}`,
      session,
    );
    expect(manager.statusCode).toBe(403);

    const other = await registerOwner(app, { email: 'overview-other@example.com' });
    const otherOverview = await get(
      app,
      `/api/v1/organizations/overview?from=${date}&to=${date}`,
      other,
    );
    expect(otherOverview.statusCode).toBe(200);
    const otherBody = otherOverview.json() as {
      revenueCents: number;
      stores: Array<{ storeId: string }>;
    };
    expect(otherBody.revenueCents).toBe(0);
    expect(otherBody.stores).toHaveLength(1);
    expect(otherBody.stores[0]?.storeId).toBe(other.storeId);
    expect(otherBody.stores.some((store) => store.storeId === session.storeId)).toBe(false);
  });
});
