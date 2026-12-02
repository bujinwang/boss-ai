import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  ImportSalesSchema,
  IsoDateSchema,
  SalesImportRowSchema,
  type DailySales,
  type SalesChannel,
} from '@bossai/shared';
import { db } from '../db/client';
import { dailySales } from '../db/schema';
import { assertStoreAccess, requireRole } from '../auth/context';
import { addDays, endOfMonth, mondayOfWeek, startOfMonth, todayInZone } from '../lib/dates';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

const StoreParamsSchema = z.object({ storeId: z.uuid() });

export const RangeQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});

export type RangeMode = 'week' | 'month';

/**
 * Resolve a `from`/`to` query pair, defaulting to the current week (Mon–Sun) or
 * the current calendar month. Dates are validated and `from <= to` is enforced.
 */
export function resolveRange(
  raw: unknown,
  mode: RangeMode,
  timezone = 'America/Edmonton',
): { from: string; to: string } {
  const query = parseInput(RangeQuerySchema, raw);
  const today = todayInZone(timezone);
  const defaultFrom = mode === 'week' ? mondayOfWeek(today) : startOfMonth(today);
  const defaultTo = mode === 'week' ? addDays(mondayOfWeek(today), 6) : endOfMonth(today);
  const from = query.from ?? defaultFrom;
  const to = query.to ?? defaultTo;
  if (from > to) throw Errors.badRequest('开始日期不能晚于结束日期');
  return { from, to };
}

export function serializeSale(row: typeof dailySales.$inferSelect): DailySales {
  return {
    id: row.id,
    storeId: row.storeId,
    date: row.date,
    channel: row.channel,
    grossCents: row.grossCents,
    feesCents: row.feesCents,
    netCents: row.netCents,
    source: row.source,
    externalId: row.externalId ?? null,
    note: row.note ?? null,
  };
}

export interface SalesImportEntry {
  date: string;
  channel: SalesChannel;
  grossCents: number;
  feesCents: number;
  externalId?: string;
  note?: string;
}

/**
 * Insert or upsert sales rows. Rows with an `externalId` are idempotent per
 * `(storeId, source, externalId)`; rows without one are always inserted.
 */
async function importSalesRows(params: {
  organizationId: string;
  storeId: string;
  source: string;
  userId: string;
  rows: SalesImportEntry[];
}): Promise<Array<typeof dailySales.$inferSelect>> {
  return db.transaction(async (tx) => {
    const saved: Array<typeof dailySales.$inferSelect> = [];
    for (const row of params.rows) {
      const netCents = row.grossCents - row.feesCents;
      const importedAt = new Date();
      const values = {
        organizationId: params.organizationId,
        storeId: params.storeId,
        date: row.date,
        channel: row.channel,
        grossCents: row.grossCents,
        feesCents: row.feesCents,
        netCents,
        source: params.source,
        externalId: row.externalId ?? null,
        note: row.note ?? null,
        importedAt,
        createdBy: params.userId,
      };

      if (row.externalId) {
        const [rowSaved] = await tx
          .insert(dailySales)
          .values(values)
          .onConflictDoUpdate({
            target: [dailySales.storeId, dailySales.source, dailySales.externalId],
            set: {
              date: values.date,
              channel: values.channel,
              grossCents: values.grossCents,
              feesCents: values.feesCents,
              netCents: values.netCents,
              note: values.note,
              importedAt,
              createdBy: params.userId,
            },
          })
          .returning();
        if (rowSaved) saved.push(rowSaved);
      } else {
        const [rowSaved] = await tx.insert(dailySales).values(values).returning();
        if (rowSaved) saved.push(rowSaved);
      }
    }
    return saved;
  });
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === ',') {
      values.push(current);
      current = '';
    } else if (char === '"') {
      inQuotes = true;
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

const CsvRowSchema = SalesImportRowSchema.extend({ date: IsoDateSchema });

export async function registerSalesRoutes(app: FastifyInstance): Promise<void> {
  app.post('/stores/:storeId/sales/import', async (request, reply) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);
    const body = parseInput(ImportSalesSchema.omit({ storeId: true }), request.body);

    const saved = await importSalesRows({
      organizationId: auth.activeOrg.organizationId,
      storeId,
      source: 'import',
      userId: auth.user.id,
      rows: body.rows.map((row) => ({ ...row, date: body.date })),
    });

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'sales.import',
      entityType: 'daily_sales',
      entityId: storeId,
      metadata: { date: body.date, source: 'import', count: saved.length },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({
      imported: saved.length,
      sales: saved.map(serializeSale),
    });
  });

  app.get('/stores/:storeId/sales', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    const store = assertStoreAccess(auth, storeId);
    const { from, to } = resolveRange(request.query, 'week', store.timezone);

    const rows = await db
      .select()
      .from(dailySales)
      .where(
        and(
          eq(dailySales.organizationId, auth.activeOrg.organizationId),
          eq(dailySales.storeId, storeId),
          gte(dailySales.date, from),
          lte(dailySales.date, to),
        ),
      )
      .orderBy(asc(dailySales.date), asc(dailySales.channel));

    const totals = rows.reduce(
      (acc, row) => ({
        grossCents: acc.grossCents + row.grossCents,
        feesCents: acc.feesCents + row.feesCents,
        netCents: acc.netCents + row.netCents,
      }),
      { grossCents: 0, feesCents: 0, netCents: 0 },
    );

    return { sales: rows.map(serializeSale), totals };
  });

  app.post('/stores/:storeId/sales/import-csv', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const { storeId } = parseInput(StoreParamsSchema, request.params);
    assertStoreAccess(auth, storeId);

    if (typeof request.body !== 'string') {
      throw Errors.badRequest('请求体必须是 CSV 文本');
    }
    const content = request.body.replace(/^﻿/, '');
    const lines = content.split(/\r?\n/);
    const headerLine = lines.shift();
    if (!headerLine || !headerLine.trim()) {
      throw Errors.badRequest('CSV 内容为空');
    }
    const headers = parseCsvLine(headerLine).map((value) => value.trim());
    const required = ['date', 'channel', 'gross'];
    if (!required.every((name) => headers.includes(name))) {
      throw Errors.badRequest('CSV 表头需包含 date,channel,gross,fees,externalId,note');
    }
    const indexByName = new Map(headers.map((name, index) => [name, index]));
    const cell = (cells: string[], name: string): string => {
      const index = indexByName.get(name);
      if (index === undefined) return '';
      return (cells[index] ?? '').trim();
    };

    const errors: Array<{ line: number; message: string }> = [];
    const grouped = new Map<string, SalesImportEntry[]>();

    lines.forEach((line, offset) => {
      const lineNumber = offset + 2;
      if (!line.trim()) return;
      const cells = parseCsvLine(line);
      const fees = cell(cells, 'fees');
      const candidate = {
        date: cell(cells, 'date'),
        channel: cell(cells, 'channel'),
        grossCents: cell(cells, 'gross'),
        feesCents: fees === '' ? 0 : fees,
        externalId: cell(cells, 'externalId') || undefined,
        note: cell(cells, 'note') || undefined,
      };
      const parsed = CsvRowSchema.safeParse(candidate);
      if (!parsed.success) {
        errors.push({
          line: lineNumber,
          message: parsed.error.issues[0]?.message ?? '数据格式有误',
        });
        return;
      }
      const row: SalesImportEntry = {
        date: parsed.data.date,
        channel: parsed.data.channel,
        grossCents: parsed.data.grossCents,
        feesCents: parsed.data.feesCents,
        externalId: parsed.data.externalId,
        note: parsed.data.note,
      };
      const bucket = grouped.get(row.date);
      if (bucket) bucket.push(row);
      else grouped.set(row.date, [row]);
    });

    let imported = 0;
    for (const [date, rows] of grouped) {
      const saved = await importSalesRows({
        organizationId: auth.activeOrg.organizationId,
        storeId,
        source: 'csv',
        userId: auth.user.id,
        rows: rows.map((row) => ({ ...row, date })),
      });
      imported += saved.length;
    }

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'sales.import_csv',
      entityType: 'daily_sales',
      entityId: storeId,
      metadata: { imported, errorCount: errors.length },
      ip: request.ip,
      requestId: request.id,
    });

    return { imported, errors };
  });
}
