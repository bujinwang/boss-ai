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
import { memberships, staff, users } from '../db/schema';
import { hashPassword } from '../auth/password';
import { addDays, mondayOfWeek, todayInZone } from '../lib/dates';

describe('schedule and timeclock modules', () => {
  let app: FastifyInstance;
  let owner: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    owner = await registerOwner(app);
  });

  afterAll(async () => {
    await app.close();
  });

  function weekStart(): string {
    return mondayOfWeek(todayInZone());
  }

  function createStaff(name: string, overrides: Record<string, unknown> = {}) {
    return post(app, `/api/v1/stores/${owner.storeId}/staff`, owner, {
      name,
      position: '店员',
      certifications: ['food_handler'],
      availability: [],
      hourlyWageCents: 1800,
      ...overrides,
    });
  }

  function createShift(payload: Record<string, unknown>) {
    return post(app, `/api/v1/stores/${owner.storeId}/shifts`, owner, payload);
  }

  async function attachStaffUser(staffId: string, name: string): Promise<TestSession> {
    const email = `staff-${Math.random().toString(36).slice(2, 10)}@example.com`;
    const password = 'CorrectHorse123';
    const passwordHash = await hashPassword(password);
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash, name, emailVerifiedAt: new Date() })
      .returning();
    if (!user) throw new Error('failed to create user');
    await db.update(staff).set({ userId: user.id }).where(eq(staff.id, staffId));
    await db.insert(memberships).values({
      organizationId: owner.orgId,
      userId: user.id,
      role: 'staff',
      storeId: owner.storeId,
    });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/json' },
      payload: { email, password },
    });
    expect(response.statusCode).toBe(200);
    const rawSetCookie = response.headers['set-cookie'];
    const setCookie = Array.isArray(rawSetCookie) ? rawSetCookie[0] : rawSetCookie;
    if (!setCookie) throw new Error('login did not set cookie');
    return {
      cookie: setCookie.split(';')[0] ?? '',
      orgId: owner.orgId,
      storeId: owner.storeId,
      userId: user.id,
      session: response.json().session,
    };
  }

  it('creates individual and batch shifts, then publishes them', async () => {
    const staffA = (await createStaff('小甲')).json().staff;
    const staffB = (await createStaff('小乙')).json().staff;
    const date = weekStart();

    const single = await createShift({
      staffId: staffA.id,
      date,
      start: '09:00',
      end: '17:00',
    });
    expect(single.statusCode).toBe(201);
    const shift = single.json().shift;
    expect(shift.status).toBe('draft');
    expect(shift.start).toBe('09:00');
    expect(shift.end).toBe('17:00');
    expect(Array.isArray(shift.conflictCodes)).toBe(true);

    const batch = await post(
      app,
      `/api/v1/stores/${owner.storeId}/shifts/batch`,
      owner,
      {
        shifts: [
          { staffId: staffB.id, date, start: '10:00', end: '14:00' },
          { staffId: staffB.id, date: addDays(date, 1), start: '10:00', end: '14:00' },
        ],
      },
    );
    expect(batch.statusCode).toBe(201);
    expect(batch.json().shifts).toHaveLength(2);
    expect(Array.isArray(batch.json().violations)).toBe(true);

    const publish = await post(
      app,
      `/api/v1/stores/${owner.storeId}/shifts/publish`,
      owner,
      { from: date, to: addDays(date, 6) },
    );
    expect(publish.statusCode).toBe(200);
    expect(publish.json().published).toBe(3);

    const listed = await get(
      app,
      `/api/v1/stores/${owner.storeId}/shifts?from=${date}&to=${addDays(date, 6)}`,
      owner,
    );
    expect(listed.statusCode).toBe(200);
    expect(listed.json().shifts).toHaveLength(3);
    for (const item of listed.json().shifts) {
      expect(item.status).toBe('published');
      expect(item.publishedAt).not.toBeNull();
    }
  });

  it('generates a schedule without persisting it', async () => {
    const staffC = (await createStaff('小丙')).json().staff;
    const date = weekStart();

    const generated = await post(
      app,
      `/api/v1/stores/${owner.storeId}/schedule/generate`,
      owner,
      {
        from: date,
        to: addDays(date, 6),
        demands: [{ date, start: '09:00', end: '17:00', count: 1 }],
      },
    );
    expect(generated.statusCode).toBe(200);
    expect(generated.json().shifts).toHaveLength(1);
    expect(generated.json().shifts[0].staffId).toBe(staffC.id);
    expect(generated.json().unfilled).toHaveLength(0);

    const listed = await get(
      app,
      `/api/v1/stores/${owner.storeId}/shifts?from=${date}&to=${addDays(date, 6)}`,
      owner,
    );
    expect(listed.json().shifts).toHaveLength(0);
  });

  it('validates a deliberately overlapping schedule', async () => {
    const staffD = (await createStaff('小丁')).json().staff;
    const date = weekStart();

    const first = await createShift({
      staffId: staffD.id,
      date,
      start: '09:00',
      end: '13:00',
    });
    expect(first.statusCode).toBe(201);

    const second = await createShift({
      staffId: staffD.id,
      date,
      start: '12:00',
      end: '16:00',
    });
    expect(second.statusCode).toBe(201);
    expect(second.json().shift.conflictCodes).toContain('OVERLAP');

    const validation = await post(
      app,
      `/api/v1/stores/${owner.storeId}/schedule/validate`,
      owner,
      { from: date, to: addDays(date, 6) },
    );
    expect(validation.statusCode).toBe(200);
    const overlap = validation
      .json()
      .violations.find(
        (violation: { code: string }) => violation.code === 'OVERLAP',
      );
    expect(overlap).toBeTruthy();
    expect(overlap.severity).toBe('error');
  });

  it('lets a staff member request a swap and the owner approves it', async () => {
    const staffA = (await createStaff('小甲')).json().staff;
    const staffB = (await createStaff('小乙')).json().staff;
    const date = weekStart();

    const shiftA = (
      await createShift({ staffId: staffA.id, date, start: '09:00', end: '17:00' })
    ).json().shift;
    const shiftB = (
      await createShift({
        staffId: staffB.id,
        date: addDays(date, 1),
        start: '10:00',
        end: '14:00',
      })
    ).json().shift;
    const staffSession = await attachStaffUser(staffA.id, '小甲');

    const requested = await post(app, '/api/v1/swaps', staffSession, {
      shiftId: shiftA.id,
      targetStaffId: staffB.id,
      reason: '家里有事需要换班',
    });
    expect(requested.statusCode).toBe(201);
    const swap = requested.json().swap;
    expect(swap.requestedByStaffId).toBe(staffA.id);
    expect(swap.targetStaffId).toBe(staffB.id);
    expect(swap.status).toBe('pending');
    expect(typeof swap.compliance.eligible).toBe('boolean');
    expect(Array.isArray(swap.compliance.blockers)).toBe(true);
    expect(Array.isArray(swap.compliance.reasons)).toBe(true);

    const foreignRequest = await post(app, '/api/v1/swaps', staffSession, {
      shiftId: shiftB.id,
      targetStaffId: staffA.id,
      reason: '我不应该能操作别人的班次',
    });
    expect(foreignRequest.statusCode).toBe(403);

    const staffList = await get(
      app,
      `/api/v1/stores/${owner.storeId}/swaps?status=pending`,
      staffSession,
    );
    expect(staffList.statusCode).toBe(200);
    expect(staffList.json().swaps).toHaveLength(1);

    const decision = await post(app, `/api/v1/swaps/${swap.id}/decision`, owner, {
      decision: 'approved',
      note: '同意换班',
    });
    expect(decision.statusCode).toBe(200);
    expect(decision.json().swap.status).toBe('approved');
    expect(decision.json().shift.staffId).toBe(staffB.id);
    expect(decision.json().shift.status).toBe('published');

    const listed = await get(
      app,
      `/api/v1/stores/${owner.storeId}/shifts?from=${date}&to=${addDays(date, 6)}`,
      owner,
    );
    const reassigned = listed
      .json()
      .shifts.find((item: { id: string }) => item.id === shiftA.id);
    expect(reassigned.staffId).toBe(staffB.id);
  });

  it('clocks staff in and out without allowing a double clock-in', async () => {
    const staffE = (await createStaff('小戊')).json().staff;
    const staffSession = await attachStaffUser(staffE.id, '小戊');

    const clockIn = await post(app, '/api/v1/timeclock/clock-in', owner, {
      storeId: owner.storeId,
      staffId: staffE.id,
    });
    expect(clockIn.statusCode).toBe(200);
    expect(clockIn.json().entry.clockOutAt).toBeNull();

    const doubleClockIn = await post(app, '/api/v1/timeclock/clock-in', owner, {
      storeId: owner.storeId,
      staffId: staffE.id,
    });
    expect(doubleClockIn.statusCode).toBe(409);

    const clockOut = await post(app, '/api/v1/timeclock/clock-out', owner, {
      storeId: owner.storeId,
      staffId: staffE.id,
    });
    expect(clockOut.statusCode).toBe(200);
    expect(clockOut.json().entry.clockOutAt).not.toBeNull();

    const doubleClockOut = await post(app, '/api/v1/timeclock/clock-out', owner, {
      storeId: owner.storeId,
      staffId: staffE.id,
    });
    expect(doubleClockOut.statusCode).toBe(409);

    const selfClockIn = await post(app, '/api/v1/timeclock/clock-in', staffSession, {
      storeId: owner.storeId,
    });
    expect(selfClockIn.statusCode).toBe(200);
    expect(selfClockIn.json().entry.staffId).toBe(staffE.id);

    const staffEntries = await get(
      app,
      `/api/v1/stores/${owner.storeId}/time-entries`,
      staffSession,
    );
    expect(staffEntries.statusCode).toBe(200);
    expect(staffEntries.json().entries).toHaveLength(2);
  });

  it('does not leak shifts or time entries across tenants', async () => {
    const other = await registerOwner(app, { email: 'other-schedule@example.com' });
    const otherStaff = (
      await post(app, `/api/v1/stores/${other.storeId}/staff`, other, {
        name: '别家员工',
        certifications: ['food_handler'],
        hourlyWageCents: 1500,
      })
    ).json().staff;
    const otherShift = (
      await post(app, `/api/v1/stores/${other.storeId}/shifts`, other, {
        staffId: otherStaff.id,
        date: weekStart(),
        start: '09:00',
        end: '12:00',
      })
    ).json().shift;

    const crossList = await get(
      app,
      `/api/v1/stores/${other.storeId}/shifts`,
      owner,
    );
    expect(crossList.statusCode).toBe(403);

    const crossValidate = await post(
      app,
      `/api/v1/stores/${other.storeId}/schedule/validate`,
      owner,
      { from: weekStart(), to: addDays(weekStart(), 6) },
    );
    expect(crossValidate.statusCode).toBe(403);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/shifts/${otherShift.id}`,
      headers: authHeaders(owner.cookie, owner.orgId, owner.storeId),
      payload: { notes: '越权修改' },
    });
    expect(crossPatch.statusCode).toBe(404);

    const crossTimeEntries = await get(
      app,
      `/api/v1/stores/${other.storeId}/time-entries`,
      owner,
    );
    expect(crossTimeEntries.statusCode).toBe(403);
  });
});
