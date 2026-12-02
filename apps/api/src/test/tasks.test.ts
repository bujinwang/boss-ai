import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { db } from '../db/client';
import { createSession } from '../auth/session';
import {
  memberships,
  notifications,
  organizations,
  staff,
  stores,
  users,
} from '../db/schema';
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
  hourlyWageCents = 0,
): Promise<StaffSession> {
  const unique = Math.random().toString(36).slice(2, 10);
  const [user] = await db
    .insert(users)
    .values({ email: `staff-${unique}@example.com`, passwordHash: 'test-hash', name })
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

/**
 * Create an unrelated tenant directly in the database. Registering every extra
 * owner through `/auth/register` would trip its 10/hour rate limit inside a
 * single test file.
 */
async function createOtherTenant(name: string): Promise<TestSession> {
  const unique = Math.random().toString(36).slice(2, 10);
  const [organization] = await db
    .insert(organizations)
    .values({ name: `${name} ${unique}` })
    .returning();
  const [store] = await db
    .insert(stores)
    .values({
      organizationId: organization.id,
      name: '外店',
      shortName: `外店${unique}`,
      city: 'Edmonton',
    })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `tenant-${unique}@example.com`, passwordHash: 'test-hash', name })
    .returning();
  await db.insert(memberships).values({
    organizationId: organization.id,
    userId: user.id,
    role: 'owner',
    storeId: null,
  });
  const { token } = await createSession(user.id, {});
  return {
    cookie: `bossai_session=${token}`,
    orgId: organization.id,
    storeId: store.id,
    userId: user.id,
    session: {
      user: { id: user.id, email: user.email, name: user.name },
      memberships: [],
      activeOrganizationId: organization.id,
      activeStoreId: store.id,
    },
  };
}

function patch(app: FastifyInstance, url: string, session: TestSession, payload?: unknown) {
  return app.inject({
    method: 'PATCH',
    url,
    headers: authHeaders(session.cookie, session.orgId, session.storeId),
    payload: payload as never,
  });
}

function del(app: FastifyInstance, url: string, session: TestSession) {
  return app.inject({
    method: 'DELETE',
    url,
    headers: authHeaders(session.cookie, session.orgId, session.storeId),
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

describe('tasks, chat and notifications', () => {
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

  describe('tasks', () => {
    it('creates, lists, completes and deletes a task', async () => {
      const created = await post(app, `/api/v1/stores/${session.storeId}/tasks`, session, {
        title: '晚班盘点',
        kind: 'count',
        dueAt: '2025-06-02T10:00:00.000Z',
      });
      expect(created.statusCode).toBe(201);
      const task = created.json().task;
      expect(task.title).toBe('晚班盘点');
      expect(task.kind).toBe('count');
      expect(task.completedAt).toBeNull();
      expect(task.createdBy).toBe(session.userId);

      const open = await get(app, `/api/v1/stores/${session.storeId}/tasks?status=open`, session);
      expect(open.statusCode).toBe(200);
      expect(open.json().tasks).toHaveLength(1);

      const completed = await patch(app, `/api/v1/tasks/${task.id}/complete`, session, {});
      expect(completed.statusCode).toBe(200);
      expect(completed.json().task.completedAt).not.toBeNull();

      const done = await get(app, `/api/v1/stores/${session.storeId}/tasks?status=done`, session);
      expect(done.json().tasks).toHaveLength(1);
      const stillOpen = await get(
        app,
        `/api/v1/stores/${session.storeId}/tasks?status=open`,
        session,
      );
      expect(stillOpen.json().tasks).toHaveLength(0);

      const deleted = await del(app, `/api/v1/tasks/${task.id}`, session);
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toEqual({ ok: true });

      const all = await get(app, `/api/v1/stores/${session.storeId}/tasks?status=all`, session);
      expect(all.json().tasks).toHaveLength(0);
    });

    it('lets assigned staff complete only their own tasks and list only their tasks', async () => {
      const staffSession = await createStaffUser(session, session.storeId, '小李');
      const ownTask = await post(app, `/api/v1/stores/${session.storeId}/tasks`, session, {
        title: '擦桌子',
        kind: 'cleaning',
        assigneeStaffId: staffSession.staffId,
      });
      const otherTask = await post(app, `/api/v1/stores/${session.storeId}/tasks`, session, {
        title: '老板的活',
        kind: 'other',
      });
      expect(ownTask.statusCode).toBe(201);
      expect(otherTask.statusCode).toBe(201);
      const ownTaskId = ownTask.json().task.id as string;
      const otherTaskId = otherTask.json().task.id as string;

      const staffHeaders = authHeaders(
        staffSession.cookie,
        staffSession.orgId,
        staffSession.storeId,
      );
      const list = await app.inject({
        method: 'GET',
        url: `/api/v1/stores/${session.storeId}/tasks?status=all`,
        headers: staffHeaders,
      });
      expect(list.statusCode).toBe(200);
      expect(list.json().tasks).toHaveLength(1);
      expect(list.json().tasks[0].id).toBe(ownTaskId);

      const completeOwn = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tasks/${ownTaskId}/complete`,
        headers: staffHeaders,
        payload: {} as never,
      });
      expect(completeOwn.statusCode).toBe(200);
      expect(completeOwn.json().task.completedAt).not.toBeNull();

      const completeOther = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tasks/${otherTaskId}/complete`,
        headers: staffHeaders,
        payload: {} as never,
      });
      expect(completeOther.statusCode).toBe(403);
      expect(completeOther.json().error.code).toBe('FORBIDDEN');

      const createAsStaff = await app.inject({
        method: 'POST',
        url: `/api/v1/stores/${session.storeId}/tasks`,
        headers: staffHeaders,
        payload: { title: '自己加的活', kind: 'prep' } as never,
      });
      expect(createAsStaff.statusCode).toBe(403);

      const deleteAsStaff = await app.inject({
        method: 'DELETE',
        url: `/api/v1/tasks/${ownTaskId}`,
        headers: staffHeaders,
      });
      expect(deleteAsStaff.statusCode).toBe(403);
    });

    it('rejects cross-tenant access to tasks', async () => {
      const other = await createOtherTenant('tasks-other');
      const created = await post(app, `/api/v1/stores/${session.storeId}/tasks`, session, {
        title: '私密待办',
        kind: 'other',
      });
      const taskId = created.json().task.id as string;

      const list = await app.inject({
        method: 'GET',
        url: `/api/v1/stores/${session.storeId}/tasks`,
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
      });
      expect(list.statusCode).toBe(403);

      const complete = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tasks/${taskId}/complete`,
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
        payload: {} as never,
      });
      expect(complete.statusCode).toBe(404);

      const remove = await app.inject({
        method: 'DELETE',
        url: `/api/v1/tasks/${taskId}`,
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
      });
      expect(remove.statusCode).toBe(404);
    });

    it('validates that the assignee belongs to the store', async () => {
      const other = await createOtherTenant('tasks-assignee');
      const [foreignStaff] = await db
        .insert(staff)
        .values({
          organizationId: other.orgId,
          storeId: other.storeId,
          name: '别家员工',
          hourlyWageCents: 1000,
        })
        .returning();

      const response = await post(app, `/api/v1/stores/${session.storeId}/tasks`, session, {
        title: '错误指派',
        kind: 'other',
        assigneeStaffId: foreignStaff.id,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('BAD_REQUEST');
    });
  });

  describe('chat', () => {
    it('sends and lists messages oldest to newest with cursor pagination', async () => {
      const first = await post(app, `/api/v1/stores/${session.storeId}/chat`, session, {
        body: '第一条消息',
      });
      expect(first.statusCode).toBe(201);
      expect(first.json().message.senderUserId).toBe(session.userId);
      expect(first.json().message.senderName).toBe('王老板');

      const second = await post(app, `/api/v1/stores/${session.storeId}/chat`, session, {
        body: '第二条消息',
      });
      expect(second.statusCode).toBe(201);

      const list = await get(app, `/api/v1/stores/${session.storeId}/chat`, session);
      expect(list.statusCode).toBe(200);
      expect(list.json().messages.map((m: { body: string }) => m.body)).toEqual([
        '第一条消息',
        '第二条消息',
      ]);

      const before = await get(
        app,
        `/api/v1/stores/${session.storeId}/chat?before=${second.json().message.id}`,
        session,
      );
      expect(before.statusCode).toBe(200);
      expect(before.json().messages.map((m: { body: string }) => m.body)).toEqual(['第一条消息']);
    });

    it('lets staff post to their own store but blocks another store', async () => {
      const staffSession = await createStaffUser(session, session.storeId, '小张');
      const otherStoreId = await createSecondStore(app, session);

      const own = await app.inject({
        method: 'POST',
        url: `/api/v1/stores/${session.storeId}/chat`,
        headers: authHeaders(staffSession.cookie, staffSession.orgId, session.storeId),
        payload: { body: '我到店了' } as never,
      });
      expect(own.statusCode).toBe(201);
      expect(own.json().message.senderStaffId).toBe(staffSession.staffId);
      expect(own.json().message.senderName).toBe('小张');

      const foreign = await app.inject({
        method: 'POST',
        url: `/api/v1/stores/${otherStoreId}/chat`,
        headers: authHeaders(staffSession.cookie, staffSession.orgId, otherStoreId),
        payload: { body: '越权消息' } as never,
      });
      expect(foreign.statusCode).toBe(403);

      const foreignList = await app.inject({
        method: 'GET',
        url: `/api/v1/stores/${otherStoreId}/chat`,
        headers: authHeaders(staffSession.cookie, staffSession.orgId, otherStoreId),
      });
      expect(foreignList.statusCode).toBe(403);
    });

    it('isolates chat messages between tenants', async () => {
      const other = await createOtherTenant('chat-other');
      await post(app, `/api/v1/stores/${session.storeId}/chat`, session, { body: '本店消息' });

      const list = await app.inject({
        method: 'GET',
        url: `/api/v1/stores/${session.storeId}/chat`,
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
      });
      expect(list.statusCode).toBe(403);
    });
  });

  describe('notifications', () => {
    it('lists notifications and marks one as read', async () => {
      const [notification] = await db
        .insert(notifications)
        .values({
          organizationId: session.orgId,
          userId: session.userId,
          type: 'payroll.reminder',
          payload: { title: '报税提醒' },
        })
        .returning();

      const list = await get(app, '/api/v1/notifications', session);
      expect(list.statusCode).toBe(200);
      expect(list.json().notifications).toHaveLength(1);
      expect(list.json().notifications[0].readAt).toBeNull();

      const read = await post(
        app,
        `/api/v1/notifications/${notification.id}/read`,
        session,
        {},
      );
      expect(read.statusCode).toBe(200);
      expect(read.json()).toEqual({ ok: true });

      const after = await get(app, '/api/v1/notifications', session);
      expect(after.json().notifications[0].readAt).not.toBeNull();
    });

    it('does not expose another user’s notifications', async () => {
      const other = await createOtherTenant('notify-other');
      const [notification] = await db
        .insert(notifications)
        .values({
          organizationId: session.orgId,
          userId: session.userId,
          type: 'info',
        })
        .returning();

      const list = await app.inject({
        method: 'GET',
        url: '/api/v1/notifications',
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
      });
      expect(list.statusCode).toBe(200);
      expect(list.json().notifications).toHaveLength(0);

      const read = await app.inject({
        method: 'POST',
        url: `/api/v1/notifications/${notification.id}/read`,
        headers: authHeaders(other.cookie, other.orgId, other.storeId),
        payload: {} as never,
      });
      expect(read.statusCode).toBe(404);
    });
  });
});
