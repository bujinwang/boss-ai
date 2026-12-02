import type { FastifyInstance } from 'fastify';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { CompleteTaskSchema, CreateTaskSchema } from '@bossai/shared';
import { db } from '../db/client';
import { staff, tasks } from '../db/schema';
import { assertStoreAccess, getStaffProfile, requireAuth, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

const storeParams = z.object({ storeId: z.uuid() });
const taskParams = z.object({ taskId: z.uuid() });

const TaskListQuerySchema = z.object({
  status: z.enum(['open', 'done', 'all']).default('open'),
});

interface TaskRow {
  id: string;
  storeId: string;
  title: string;
  kind: string;
  assigneeStaffId: string | null;
  dueAt: Date | null;
  completedAt: Date | null;
  createdBy: string | null;
  assigneeName: string | null;
}

function toTask(row: TaskRow) {
  return {
    id: row.id,
    storeId: row.storeId,
    title: row.title,
    kind: row.kind as 'prep' | 'cleaning' | 'count' | 'expiry' | 'other',
    assigneeStaffId: row.assigneeStaffId,
    assigneeName: row.assigneeName,
    dueAt: row.dueAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdBy: row.createdBy ?? '',
  };
}

export async function registerTaskRoutes(app: FastifyInstance): Promise<void> {
  // DELETE requests carry no body; drop a stray JSON content-type so the shared
  // JSON body parser does not try to parse an empty payload.
  app.addHook('onRequest', async (request) => {
    if (request.method === 'DELETE') {
      delete request.headers['content-type'];
    }
  });

  app.get('/stores/:storeId/tasks', async (request) => {
    const auth = requireAuth(request);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const query = parseInput(TaskListQuerySchema, request.query ?? {});

    const conditions = [eq(tasks.organizationId, auth.activeOrg.organizationId), eq(tasks.storeId, storeId)];
    if (query.status === 'open') conditions.push(isNull(tasks.completedAt));
    if (query.status === 'done') conditions.push(isNotNull(tasks.completedAt));

    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile) return { tasks: [] };
      conditions.push(eq(tasks.assigneeStaffId, profile.id));
    }

    const rows = await db
      .select({
        id: tasks.id,
        storeId: tasks.storeId,
        title: tasks.title,
        kind: tasks.kind,
        assigneeStaffId: tasks.assigneeStaffId,
        dueAt: tasks.dueAt,
        completedAt: tasks.completedAt,
        createdBy: tasks.createdBy,
        assigneeName: staff.name,
      })
      .from(tasks)
      .leftJoin(staff, eq(staff.id, tasks.assigneeStaffId))
      .where(and(...conditions))
      .orderBy(asc(tasks.dueAt), asc(tasks.createdAt));

    return { tasks: rows.map(toTask) };
  });

  app.post('/stores/:storeId/tasks', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(storeParams, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreateTaskSchema.omit({ storeId: true }), request.body);

    let assigneeName: string | null = null;
    if (input.assigneeStaffId) {
      const [assignee] = await db
        .select({ id: staff.id, name: staff.name })
        .from(staff)
        .where(
          and(
            eq(staff.id, input.assigneeStaffId),
            eq(staff.organizationId, auth.activeOrg.organizationId),
            eq(staff.storeId, storeId),
          ),
        )
        .limit(1);
      if (!assignee) throw Errors.badRequest('指派的员工不属于该门店');
      assigneeName = assignee.name;
    }

    const [row] = await db
      .insert(tasks)
      .values({
        organizationId: auth.activeOrg.organizationId,
        storeId,
        title: input.title,
        kind: input.kind,
        assigneeStaffId: input.assigneeStaffId ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        createdBy: auth.user.id,
      })
      .returning();
    if (!row) throw new Error('Failed to create task');

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'task.create',
      entityType: 'task',
      entityId: row.id,
      metadata: { storeId, title: row.title, kind: row.kind },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({
      task: toTask({
        ...row,
        assigneeName,
      }),
    });
  });

  app.patch('/tasks/:taskId/complete', async (request) => {
    const auth = requireAuth(request);
    const { taskId } = parseInput(taskParams, request.params);
    const input = parseInput(CompleteTaskSchema, request.body ?? {});

    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, auth.activeOrg.organizationId)))
      .limit(1);
    if (!task) throw Errors.notFound('待办不存在');
    assertStoreAccess(auth, task.storeId);

    if (auth.activeOrg.role === 'staff') {
      const profile = await getStaffProfile(auth);
      if (!profile || task.assigneeStaffId !== profile.id) {
        throw Errors.forbidden('只能完成分配给自己的待办');
      }
    }

    const [updated] = await db
      .update(tasks)
      .set({
        completedAt: task.completedAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(eq(tasks.id, taskId), eq(tasks.organizationId, auth.activeOrg.organizationId)),
      )
      .returning();
    if (!updated) throw Errors.notFound('待办不存在');

    let assigneeName: string | null = null;
    if (updated.assigneeStaffId) {
      const [assignee] = await db
        .select({ name: staff.name })
        .from(staff)
        .where(eq(staff.id, updated.assigneeStaffId))
        .limit(1);
      assigneeName = assignee?.name ?? null;
    }

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'task.complete',
      entityType: 'task',
      entityId: updated.id,
      metadata: { storeId: updated.storeId, note: input.note ?? null },
      ip: request.ip,
      requestId: request.id,
    });

    return { task: toTask({ ...updated, assigneeName }) };
  });

  app.delete('/tasks/:taskId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { taskId } = parseInput(taskParams, request.params);

    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, auth.activeOrg.organizationId)))
      .limit(1);
    if (!task) throw Errors.notFound('待办不存在');
    assertStoreAccess(auth, task.storeId);

    await db
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, auth.activeOrg.organizationId)));

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'task.delete',
      entityType: 'task',
      entityId: taskId,
      metadata: { storeId: task.storeId, title: task.title },
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true as const };
  });
}
