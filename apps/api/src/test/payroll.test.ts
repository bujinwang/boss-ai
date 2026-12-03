import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { createSession } from '../auth/session';
import { memberships, scheduleRules, shifts, staff, timeEntries, users } from '../db/schema';
import {
  authHeaders,
  createTestApp,
  get,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

interface StaffSession {
  cookie: string;
  orgId: string;
  storeId: string;
  userId: string;
  staffId: string;
}

async function createStaffUser(
  owner: TestSession,
  storeId: string,
  name: string,
  hourlyWageCents: number,
): Promise<StaffSession> {
  const unique = Math.random().toString(36).slice(2, 10);
  const [user] = await db
    .insert(users)
    .values({ email: `payroll-staff-${unique}@example.com`, passwordHash: 'test-hash', name })
    .returning();
  await db.insert(memberships).values({
    organizationId: owner.orgId,
    userId: user.id,
    role: 'staff',
    storeId,
  });
  const [staffRow] = await db
    .insert(staff)
    .values({
      organizationId: owner.orgId,
      storeId,
      userId: user.id,
      name,
      hourlyWageCents,
    })
    .returning();
  const { token } = await createSession(user.id, {});
  return {
    cookie: `bossai_session=${token}`,
    orgId: owner.orgId,
    storeId,
    userId: user.id,
    staffId: staffRow.id,
  };
}

async function insertStaff(
  owner: TestSession,
  storeId: string,
  name: string,
  hourlyWageCents: number,
) {
  const [row] = await db
    .insert(staff)
    .values({ organizationId: owner.orgId, storeId, name, hourlyWageCents })
    .returning();
  return row;
}

async function insertTimeEntry(
  owner: TestSession,
  storeId: string,
  staffId: string,
  clockInAt: string,
  clockOutAt: string,
) {
  await db.insert(timeEntries).values({
    organizationId: owner.orgId,
    storeId,
    staffId,
    clockInAt: new Date(clockInAt),
    clockOutAt: new Date(clockOutAt),
  });
}

async function createSecondStore(app: FastifyInstance, session: TestSession): Promise<string> {
  const created = await post(app, '/api/v1/stores', session, {
    name: '二店',
    shortName: '二店',
    timezone: 'America/Edmonton',
  });
  expect(created.statusCode).toBe(201);
  return created.json().store.id as string;
}

describe('payroll runs and tax', () => {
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

  it('computes a payroll run from time entries and published shifts', async () => {
    const staffA = await createStaffUser(session, session.storeId, '小a', 2000);
    const staffB = await insertStaff(session, session.storeId, '小b', 1500);
    const staffC = await insertStaff(session, session.storeId, '小c', 1000);

    await insertTimeEntry(
      session,
      session.storeId,
      staffA.staffId,
      '2025-06-02T09:00:00.000Z',
      '2025-06-02T17:00:00.000Z',
    );
    await insertTimeEntry(
      session,
      session.storeId,
      staffB.id,
      '2025-06-03T09:00:00.000Z',
      '2025-06-03T13:00:00.000Z',
    );

    // Published shifts: staff C has no time entries so the shift is the fallback.
    // Staff A also has a published shift which must NOT double-count their hours.
    await db.insert(shifts).values([
      {
        organizationId: session.orgId,
        storeId: session.storeId,
        staffId: staffC.id,
        date: '2025-06-04',
        startTime: '09:00',
        endTime: '13:00',
        status: 'published',
      },
      {
        organizationId: session.orgId,
        storeId: session.storeId,
        staffId: staffA.staffId,
        date: '2025-06-02',
        startTime: '09:00',
        endTime: '17:00',
        status: 'published',
      },
    ]);

    const response = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(response.statusCode).toBe(201);
    const run = response.json().payrollRun;

    expect(run.status).toBe('draft');
    expect(run.storeId).toBe(session.storeId);
    expect(run.taxYear).toBe(2025);
    expect(run.provisionalRates).toBe(false);
    expect(run.lines).toHaveLength(3);

    const lineA = run.lines.find((l: { staffId: string }) => l.staffId === staffA.staffId);
    const lineB = run.lines.find((l: { staffId: string }) => l.staffId === staffB.id);
    const lineC = run.lines.find((l: { staffId: string }) => l.staffId === staffC.id);

    expect(lineA.hours).toBe(8);
    expect(lineA.grossCents).toBe(16_000);
    expect(lineB.hours).toBe(4);
    expect(lineB.grossCents).toBe(6_000);
    expect(lineC.hours).toBe(4);
    expect(lineC.grossCents).toBe(4_000);

    expect(run.totals.grossCents).toBe(26_000);
    const lineGross = run.lines.reduce(
      (total: number, line: { grossCents: number }) => total + line.grossCents,
      0,
    );
    const lineDeductions = run.lines.reduce(
      (total: number, line: { grossCents: number; netCents: number }) =>
        total + (line.grossCents - line.netCents),
      0,
    );
    expect(lineGross).toBe(26_000);
    expect(run.totals.deductionsCents).toBe(lineDeductions);
    expect(run.totals.deductionsCents).toBeGreaterThan(0);
    expect(run.totals.netCents).toBe(run.totals.grossCents - run.totals.deductionsCents);

    // Owner can approve, then list and fetch the run.
    const approved = await post(
      app,
      `/api/v1/payroll/runs/${run.id}/approve`,
      session,
      {},
    );
    expect(approved.statusCode).toBe(200);
    expect(approved.json().payrollRun.status).toBe('approved');

    const list = await get(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs?year=2025`,
      session,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().payrollRuns).toHaveLength(1);
    expect(list.json().payrollRuns[0].id).toBe(run.id);
    expect(list.json().payrollRuns[0].lines).toHaveLength(3);

    const single = await get(app, `/api/v1/payroll/runs/${run.id}`, session);
    expect(single.statusCode).toBe(200);
    expect(single.json().payrollRun.id).toBe(run.id);

    // Staff can read their own line only.
    const staffView = await app.inject({
      method: 'GET',
      url: `/api/v1/payroll/runs/${run.id}`,
      headers: authHeaders(staffA.cookie, staffA.orgId, staffA.storeId),
    });
    expect(staffView.statusCode).toBe(200);
    expect(staffView.json().payrollRun.lines).toHaveLength(1);
    expect(staffView.json().payrollRun.lines[0].staffId).toBe(staffA.staffId);
    expect(staffView.json().payrollRun.totals.grossCents).toBe(16_000);

    const staffList = await app.inject({
      method: 'GET',
      url: `/api/v1/stores/${session.storeId}/payroll/runs?year=2025`,
      headers: authHeaders(staffA.cookie, staffA.orgId, staffA.storeId),
    });
    expect(staffList.statusCode).toBe(200);
    expect(staffList.json().payrollRuns).toHaveLength(1);
    expect(staffList.json().payrollRuns[0].lines).toHaveLength(1);
    expect(staffList.json().payrollRuns[0].totals.grossCents).toBe(16_000);
  });

  it('applies Alberta overtime premiums and store thresholds', async () => {
    const member = await insertStaff(session, session.storeId, '加班员工', 2_000);
    // 09:00Z–19:00Z is 03:00–13:00 in Edmonton (MDT), i.e. 10 local hours.
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-02T09:00:00.000Z',
      '2025-06-02T19:00:00.000Z',
    );
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-03T09:00:00.000Z',
      '2025-06-03T19:00:00.000Z',
    );

    const first = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(first.statusCode).toBe(201);
    const line = first.json().payrollRun.lines[0];
    expect(line.hours).toBe(20);
    expect(line.regularHours).toBe(16);
    expect(line.overtimeHours).toBe(4);
    expect(line.overtimePremiumCents).toBe(4_000);
    expect(line.grossCents).toBe(44_000);
    expect(line.warnings.some((warning: string) => warning.includes('加班'))).toBe(true);

    // A store can raise its daily threshold; 10h days then stop being overtime.
    await db
      .update(scheduleRules)
      .set({ dailyOvertimeHours: 10 })
      .where(eq(scheduleRules.storeId, session.storeId));
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-16T09:00:00.000Z',
      '2025-06-16T19:00:00.000Z',
    );
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-17T09:00:00.000Z',
      '2025-06-17T19:00:00.000Z',
    );

    const second = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-16',
        periodEnd: '2025-06-30',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(second.statusCode).toBe(201);
    const secondLine = second.json().payrollRun.lines[0];
    expect(secondLine.hours).toBe(20);
    expect(secondLine.overtimeHours).toBe(0);
    expect(secondLine.grossCents).toBe(40_000);
  });

  it('aggregates every published shift for staff without time entries', async () => {
    const member = await insertStaff(session, session.storeId, '排班员工', 1_500);
    await db.insert(shifts).values([
      {
        organizationId: session.orgId,
        storeId: session.storeId,
        staffId: member.id,
        date: '2025-06-02',
        startTime: '09:00',
        endTime: '17:00',
        status: 'published',
      },
      {
        organizationId: session.orgId,
        storeId: session.storeId,
        staffId: member.id,
        date: '2025-06-03',
        startTime: '09:00',
        endTime: '13:00',
        status: 'published',
      },
    ]);

    const response = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(response.statusCode).toBe(201);
    const line = response.json().payrollRun.lines[0];
    expect(line.hours).toBe(12);
    expect(line.regularHours).toBe(12);
    expect(line.overtimeHours).toBe(0);
    expect(line.grossCents).toBe(18_000);
  });

  it('rejects runs with no hours and non-owner approval', async () => {
    const staffSession = await createStaffUser(session, session.storeId, '小d', 2000);

    const empty = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.code).toBe('BAD_REQUEST');

    const staffCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${session.storeId}/payroll/runs`,
      headers: authHeaders(staffSession.cookie, staffSession.orgId, staffSession.storeId),
      payload: {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
      } as never,
    });
    expect(staffCreate.statusCode).toBe(403);
  });

  it('uses YTD CPP/EI caps and marks provisional rates for 2026', async () => {
    const member = await insertStaff(session, session.storeId, '高薪员工', 1_000_000);
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2026-01-05T09:00:00.000Z',
      '2026-01-05T17:00:00.000Z',
    );
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2026-01-20T09:00:00.000Z',
      '2026-01-20T17:00:00.000Z',
    );

    const first = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2026-01-01',
        periodEnd: '2026-01-15',
        taxYear: 2026,
        payPeriodsPerYear: 26,
      },
    );
    expect(first.statusCode).toBe(201);
    const firstRun = first.json().payrollRun;
    expect(firstRun.provisionalRates).toBe(true);
    expect(firstRun.lines[0].warnings.length).toBeGreaterThan(0);
    expect(firstRun.lines[0].cppCents).toBeGreaterThan(0);
    expect(firstRun.lines[0].eiCents).toBeGreaterThan(0);

    const approved = await post(
      app,
      `/api/v1/payroll/runs/${firstRun.id}/approve`,
      session,
      {},
    );
    expect(approved.statusCode).toBe(200);

    const second = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2026-01-16',
        periodEnd: '2026-01-31',
        taxYear: 2026,
        payPeriodsPerYear: 26,
      },
    );
    expect(second.statusCode).toBe(201);
    const secondRun = second.json().payrollRun;
    // First run already reached the annual CPP/EI caps, so the second is 0.
    expect(secondRun.lines[0].cppCents).toBe(0);
    expect(secondRun.lines[0].eiCents).toBe(0);
  });

  it('creates a tax reminder and derives the tax summary', async () => {
    const member = await insertStaff(session, session.storeId, '小e', 15_000);
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-02T09:00:00.000Z',
      '2025-06-02T17:00:00.000Z',
    );

    const runResponse = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    expect(runResponse.statusCode).toBe(201);
    const run = runResponse.json().payrollRun;
    const line = run.lines[0];

    const reminderResponse = await post(
      app,
      `/api/v1/stores/${session.storeId}/tax/reminders`,
      session,
      { type: 'gst', dueDate: '2025-06-30', amountCents: 5000 },
    );
    expect(reminderResponse.statusCode).toBe(201);
    expect(reminderResponse.json().reminder.type).toBe('gst');
    expect(reminderResponse.json().reminder.amountCents).toBe(5000);

    const summary = await get(
      app,
      `/api/v1/stores/${session.storeId}/tax/summary?year=2025&month=6`,
      session,
    );
    expect(summary.statusCode).toBe(200);
    const body = summary.json();
    interface Remittance {
      type: string;
      dueDate: string;
      amountCents: number;
      status: string;
    }
    const remittances = body.remittances as Remittance[];
    const byType = new Map<string, Remittance>(
      remittances.map((item) => [item.type, item]),
    );

    expect(byType.get('cpp')?.amountCents).toBe(line.cppCents);
    expect(byType.get('ei')?.amountCents).toBe(line.eiCents);
    expect(byType.get('federal_tax')?.amountCents).toBe(line.federalTaxCents);
    expect(byType.get('provincial_tax')?.amountCents).toBe(line.provincialTaxCents);
    expect(byType.get('cpp')?.dueDate).toBe('2025-07-15');
    expect(byType.get('gst')?.amountCents).toBe(5000);
    expect(body.gst).toEqual({ amountCents: 5000, dueDate: '2025-06-30' });
  });

  it('enforces tenant isolation and store access', async () => {
    const member = await insertStaff(session, session.storeId, '小f', 2000);
    await insertTimeEntry(
      session,
      session.storeId,
      member.id,
      '2025-06-02T09:00:00.000Z',
      '2025-06-02T17:00:00.000Z',
    );
    const created = await post(
      app,
      `/api/v1/stores/${session.storeId}/payroll/runs`,
      session,
      {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
        payPeriodsPerYear: 26,
      },
    );
    const runId = created.json().payrollRun.id as string;

    const other = await registerOwner(app, { email: 'payroll-other@example.com' });

    const crossCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${session.storeId}/payroll/runs`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
      payload: {
        periodStart: '2025-06-01',
        periodEnd: '2025-06-15',
        taxYear: 2025,
      } as never,
    });
    expect(crossCreate.statusCode).toBe(403);

    const crossGet = await app.inject({
      method: 'GET',
      url: `/api/v1/payroll/runs/${runId}`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
    });
    expect(crossGet.statusCode).toBe(404);

    const crossApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/payroll/runs/${runId}/approve`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
      payload: {} as never,
    });
    expect(crossApprove.statusCode).toBe(404);

    const crossSummary = await app.inject({
      method: 'GET',
      url: `/api/v1/stores/${session.storeId}/tax/summary?year=2025&month=6`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
    });
    expect(crossSummary.statusCode).toBe(403);

    // A staff member assigned to store A cannot reach store B.
    const staffSession = await createStaffUser(session, session.storeId, '小g', 2000);
    const otherStoreId = await createSecondStore(app, session);

    const foreignStore = await app.inject({
      method: 'GET',
      url: `/api/v1/stores/${otherStoreId}/payroll/runs?year=2025`,
      headers: authHeaders(staffSession.cookie, staffSession.orgId, otherStoreId),
    });
    expect(foreignStore.statusCode).toBe(403);

    const foreignChat = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${otherStoreId}/chat`,
      headers: authHeaders(staffSession.cookie, staffSession.orgId, otherStoreId),
      payload: { body: '越权' } as never,
    });
    expect(foreignChat.statusCode).toBe(403);
  });

  it('allows only owners to create tax reminders', async () => {
    const staffSession = await createStaffUser(session, session.storeId, '小h', 2000);
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${session.storeId}/tax/reminders`,
      headers: authHeaders(staffSession.cookie, staffSession.orgId, staffSession.storeId),
      payload: { type: 'gst', dueDate: '2025-06-30', amountCents: 1000 } as never,
    });
    expect(response.statusCode).toBe(403);
  });
});
