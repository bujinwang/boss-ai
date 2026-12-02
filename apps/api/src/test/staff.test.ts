import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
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
import { mondayOfWeek, todayInZone } from '../lib/dates';

describe('staff module', () => {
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

  function createStaff(overrides: Record<string, unknown> = {}) {
    return post(app, `/api/v1/stores/${owner.storeId}/staff`, owner, {
      name: '小李',
      position: '咖啡师',
      certifications: ['food_handler'],
      availability: [],
      hourlyWageCents: 1800,
      ...overrides,
    });
  }

  async function attachStaffUser(
    staffId: string,
    name: string,
  ): Promise<TestSession> {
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

  it('creates, lists, updates and soft-deactivates staff', async () => {
    const created = await createStaff();
    expect(created.statusCode).toBe(201);
    const createdStaff = created.json().staff;
    expect(createdStaff.name).toBe('小李');
    expect(createdStaff.active).toBe(true);
    expect(createdStaff.weeklyHours).toBe(0);
    expect(createdStaff.userId).toBeNull();

    const list = await get(app, `/api/v1/stores/${owner.storeId}/staff`, owner);
    expect(list.statusCode).toBe(200);
    expect(list.json().staff).toHaveLength(1);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/stores/${owner.storeId}/staff/${createdStaff.id}`,
      headers: {
        cookie: owner.cookie,
        'x-requested-with': 'XMLHttpRequest',
        'content-type': 'application/json',
        'x-org-id': owner.orgId,
        'x-store-id': owner.storeId,
      },
      payload: { position: '店长', hourlyWageCents: 2400 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().staff.position).toBe('店长');
    expect(updated.json().staff.hourlyWageCents).toBe(2400);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/stores/${owner.storeId}/staff/${createdStaff.id}`,
      headers: {
        cookie: owner.cookie,
        'x-requested-with': 'XMLHttpRequest',
        'x-org-id': owner.orgId,
        'x-store-id': owner.storeId,
      },
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().ok).toBe(true);

    const after = await get(app, `/api/v1/stores/${owner.storeId}/staff`, owner);
    expect(after.json().staff[0].active).toBe(false);
  });

  it('computes weeklyHours from shifts in the current Monday-Sunday week', async () => {
    const created = await createStaff({ name: '阿明' });
    const staffId = created.json().staff.id;
    const date = mondayOfWeek(todayInZone());

    const shift = await post(app, `/api/v1/stores/${owner.storeId}/shifts`, owner, {
      staffId,
      date,
      start: '09:00',
      end: '17:00',
    });
    expect(shift.statusCode).toBe(201);

    const list = await get(app, `/api/v1/stores/${owner.storeId}/staff`, owner);
    expect(list.json().staff[0].weeklyHours).toBe(8);
  });

  it('lets staff see only their own record and /me/staff', async () => {
    const own = await createStaff({ name: '小红' });
    const other = await createStaff({ name: '小绿' });
    const staffSession = await attachStaffUser(own.json().staff.id, '小红');

    const list = await get(app, `/api/v1/stores/${owner.storeId}/staff`, staffSession);
    expect(list.statusCode).toBe(200);
    expect(list.json().staff).toHaveLength(1);
    expect(list.json().staff[0].id).toBe(own.json().staff.id);
    expect(list.json().staff[0].id).not.toBe(other.json().staff.id);
    expect(list.json().staff[0].userId).toBe(staffSession.userId);

    const me = await get(app, '/api/v1/me/staff', staffSession);
    expect(me.statusCode).toBe(200);
    expect(me.json().staff.id).toBe(own.json().staff.id);

    const ownerMe = await get(app, '/api/v1/me/staff', owner);
    expect(ownerMe.statusCode).toBe(200);
    expect(ownerMe.json().staff).toBeNull();

    const forbidden = await post(app, `/api/v1/stores/${owner.storeId}/staff`, staffSession, {
      name: '越权',
      hourlyWageCents: 1000,
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('does not leak staff across tenants', async () => {
    const created = await createStaff();
    const other = await registerOwner(app, { email: 'other-tenant@example.com' });

    const crossList = await get(app, `/api/v1/stores/${owner.storeId}/staff`, other);
    expect(crossList.statusCode).toBe(403);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/stores/${owner.storeId}/staff/${created.json().staff.id}`,
      headers: {
        cookie: other.cookie,
        'x-requested-with': 'XMLHttpRequest',
        'content-type': 'application/json',
        'x-org-id': other.orgId,
        'x-store-id': other.storeId,
      },
      payload: { name: '篡改' },
    });
    expect(crossPatch.statusCode).toBe(403);

    const ownStoreWrongStaff = await app.inject({
      method: 'PATCH',
      url: `/api/v1/stores/${owner.storeId}/staff/00000000-0000-4000-8000-000000000000`,
      headers: {
        cookie: owner.cookie,
        'x-requested-with': 'XMLHttpRequest',
        'content-type': 'application/json',
        'x-org-id': owner.orgId,
        'x-store-id': owner.storeId,
      },
      payload: { name: '不存在' },
    });
    expect(ownStoreWrongStaff.statusCode).toBe(404);
  });
});
