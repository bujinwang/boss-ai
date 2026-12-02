import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { CreateExpenseSchema, type Expense } from '@bossai/shared';
import { db } from '../db/client';
import { expenses } from '../db/schema';
import { assertStoreAccess, requireRole } from '../auth/context';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import { resolveRange } from './sales';

const StoreParamsSchema = z.object({ storeId: z.uuid() });
const ExpenseParamsSchema = z.object({ expenseId: z.uuid() });

function serializeExpense(row: typeof expenses.$inferSelect): Expense {
  return {
    id: row.id,
    storeId: row.storeId,
    date: row.date,
    category: row.category,
    amountCents: row.amountCents,
    note: row.note ?? null,
  };
}

export async function registerExpenseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/stores/:storeId/expenses', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const { from, to } = resolveRange(request.query, 'month', store.timezone);

    const rows = await db
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.organizationId, auth.activeOrg.organizationId),
          eq(expenses.storeId, storeId),
          gte(expenses.date, from),
          lte(expenses.date, to),
        ),
      )
      .orderBy(asc(expenses.date), asc(expenses.createdAt));

    return { expenses: rows.map(serializeExpense) };
  });

  app.post('/stores/:storeId/expenses', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const input = parseInput(CreateExpenseSchema.omit({ storeId: true }), request.body);

    const [expense] = await db
      .insert(expenses)
      .values({
        organizationId: auth.activeOrg.organizationId,
        storeId,
        date: input.date,
        category: input.category,
        amountCents: input.amountCents,
        note: input.note ?? null,
        createdBy: auth.user.id,
      })
      .returning();
    if (!expense) throw new Error('Failed to create expense');

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'expense.create',
      entityType: 'expense',
      entityId: expense.id,
      metadata: {
        storeId,
        date: expense.date,
        category: expense.category,
        amountCents: expense.amountCents,
      },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ expense: serializeExpense(expense) });
  });

  app.delete('/expenses/:expenseId', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { expenseId } = parseInput(ExpenseParamsSchema, request.params);

    const [expense] = await db
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.id, expenseId),
          eq(expenses.organizationId, auth.activeOrg.organizationId),
        ),
      )
      .limit(1);
    if (!expense) throw Errors.notFound('支出记录不存在');
    assertStoreAccess(auth, expense.storeId);

    await db
      .delete(expenses)
      .where(
        and(
          eq(expenses.id, expenseId),
          eq(expenses.organizationId, auth.activeOrg.organizationId),
        ),
      );

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'expense.delete',
      entityType: 'expense',
      entityId: expenseId,
      metadata: { storeId: expense.storeId, amountCents: expense.amountCents },
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true };
  });
}
