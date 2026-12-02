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
import { memberships } from '../db/schema';
import { todayInZone } from '../lib/dates';

describe('sales, reconciliation and expenses', () => {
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

  it('imports sales idempotently and reports totals', async () => {
    const date = todayInZone();
    const first = await post(
      app,
      `/api/v1/stores/${session.storeId}/sales/import`,
      session,
      {
        date,
        rows: [
          { channel: 'pos_card', grossCents: 10000, feesCents: 200, externalId: 'ext-1' },
          { channel: 'ubereats', grossCents: 5000, feesCents: 1500, externalId: 'ext-2' },
          { channel: 'pos_cash', grossCents: 3000, feesCents: 0 },
        ],
      },
    );
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as {
      imported: number;
      sales: Array<{ id: string; externalId: string | null; grossCents: number; feesCents: number; netCents: number; source: string }>;
    };
    expect(firstBody.imported).toBe(3);
    expect(firstBody.sales).toHaveLength(3);
    for (const sale of firstBody.sales) {
      expect(sale.netCents).toBe(sale.grossCents - sale.feesCents);
      expect(sale.source).toBe('import');
    }
    const original = firstBody.sales.find((sale) => sale.externalId === 'ext-1');
    expect(original).toBeDefined();

    const reimport = await post(
      app,
      `/api/v1/stores/${session.storeId}/sales/import`,
      session,
      {
        date,
        rows: [
          { channel: 'pos_card', grossCents: 12000, feesCents: 200, externalId: 'ext-1' },
        ],
      },
    );
    expect(reimport.statusCode).toBe(201);
    const reimportBody = reimport.json() as {
      imported: number;
      sales: Array<{ id: string; grossCents: number; netCents: number }>;
    };
    expect(reimportBody.imported).toBe(1);
    expect(reimportBody.sales[0]?.id).toBe(original?.id);
    expect(reimportBody.sales[0]?.grossCents).toBe(12000);
    expect(reimportBody.sales[0]?.netCents).toBe(11800);

    const list = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=${date}`,
      session,
    );
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as {
      sales: unknown[];
      totals: { grossCents: number; feesCents: number; netCents: number };
    };
    expect(listBody.sales).toHaveLength(3);
    expect(listBody.totals).toEqual({
      grossCents: 20000,
      feesCents: 1700,
      netCents: 18300,
    });

    const invalidRange = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=2020-01-01`,
      session,
    );
    expect(invalidRange.statusCode).toBe(400);
    expect(invalidRange.json().error.code).toBe('BAD_REQUEST');
  });

  it('imports CSV rows and reports invalid lines', async () => {
    const date = todayInZone();
    const csv = [
      'date,channel,gross,fees,externalId,note',
      `${date},pos_card,45.50,0.50,csv-1,"Lunch, rush"`,
      `${date},pos_cash,20.00,0,csv-2,Dinner`,
      `${date},not_a_channel,10.00,0,csv-3,Bad`,
      '',
    ].join('\n');

    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${session.storeId}/sales/import-csv`,
      headers: {
        ...authHeaders(session.cookie, session.orgId, session.storeId),
        'content-type': 'text/csv',
      },
      payload: csv,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      imported: number;
      errors: Array<{ line: number; message: string }>;
    };
    expect(body.imported).toBe(2);
    expect(body.errors).toHaveLength(1);
    expect(body.errors[0]?.line).toBe(4);

    const reimport = await app.inject({
      method: 'POST',
      url: `/api/v1/stores/${session.storeId}/sales/import-csv`,
      headers: {
        ...authHeaders(session.cookie, session.orgId, session.storeId),
        'content-type': 'text/csv',
      },
      payload: csv,
    });
    expect(reimport.statusCode).toBe(200);

    const list = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=${date}`,
      session,
    );
    const listBody = list.json() as {
      sales: unknown[];
      totals: { grossCents: number; feesCents: number; netCents: number };
    };
    expect(listBody.sales).toHaveLength(2);
    expect(listBody.totals).toEqual({
      grossCents: 6550,
      feesCents: 50,
      netCents: 6500,
    });
  });

  it('reconciles a day, then blocks close until variances are explained', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [
        { channel: 'pos_card', grossCents: 10000, feesCents: 1000, externalId: 'r-1' },
        { channel: 'pos_cash', grossCents: 5000, feesCents: 0, externalId: 'r-2' },
      ],
    });

    const created = await post(
      app,
      `/api/v1/stores/${session.storeId}/reconciliations`,
      session,
      { date },
    );
    expect(created.statusCode).toBe(200);
    const createdBody = created.json() as {
      reconciliation: {
        id: string;
        expectedCents: number;
        feesCents: number;
        expectedNetCents: number;
        receivedCents: number;
        varianceCents: number;
        unexplainedCents: number;
        status: string;
        channels: Array<{ channel: string; varianceCents: number; attributed: boolean }>;
      };
    };
    const reconciliation = createdBody.reconciliation;
    expect(reconciliation.expectedCents).toBe(15000);
    expect(reconciliation.feesCents).toBe(1000);
    expect(reconciliation.expectedNetCents).toBe(14000);
    expect(reconciliation.receivedCents).toBe(14000);
    expect(reconciliation.varianceCents).toBe(0);
    expect(reconciliation.unexplainedCents).toBe(0);
    expect(reconciliation.channels).toHaveLength(2);

    const corrected = await app.inject({
      method: 'PATCH',
      url: `/api/v1/reconciliations/${reconciliation.id}/items/pos_card`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: {
        channel: 'pos_card',
        correctedActualCents: 8500,
        reason: '盘点差异',
      },
    });
    expect(corrected.statusCode).toBe(200);
    const correctedBody = corrected.json() as {
      reconciliation: {
        expectedNetCents: number;
        receivedCents: number;
        varianceCents: number;
        unexplainedCents: number;
        channels: Array<{
          channel: string;
          varianceCents: number;
          kind: string;
          attributed: boolean;
        }>;
      };
    };
    expect(correctedBody.reconciliation.receivedCents).toBe(13500);
    expect(correctedBody.reconciliation.varianceCents).toBe(500);
    expect(correctedBody.reconciliation.unexplainedCents).toBe(500);
    const correctedCard = correctedBody.reconciliation.channels.find(
      (channel) => channel.channel === 'pos_card',
    );
    expect(correctedCard?.varianceCents).toBe(500);
    expect(correctedCard?.kind).toBe('unexplained');
    expect(correctedCard?.attributed).toBe(false);

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/reconciliations/${reconciliation.id}/close`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { countedCashCents: 5000 },
    });
    expect(blocked.statusCode).toBe(409);
    const blockedBody = blocked.json() as {
      error: { code: string; details: { blockers: string[]; unexplainedCents: number } };
    };
    expect(blockedBody.error.code).toBe('CONFLICT');
    expect(blockedBody.error.details.unexplainedCents).toBe(500);
    expect(blockedBody.error.details.blockers.length).toBeGreaterThan(0);

    const reCorrected = await app.inject({
      method: 'PATCH',
      url: `/api/v1/reconciliations/${reconciliation.id}/items/pos_card`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: {
        channel: 'pos_card',
        correctedActualCents: 9000,
        reason: '重新清点确认',
      },
    });
    expect(reCorrected.statusCode).toBe(200);
    const reCorrectedBody = reCorrected.json() as {
      reconciliation: { varianceCents: number; unexplainedCents: number };
    };
    expect(reCorrectedBody.reconciliation.varianceCents).toBe(0);
    expect(reCorrectedBody.reconciliation.unexplainedCents).toBe(0);

    const cashBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/reconciliations/${reconciliation.id}/close`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { countedCashCents: 4000 },
    });
    expect(cashBlocked.statusCode).toBe(409);
    expect(cashBlocked.json().error.code).toBe('CONFLICT');

    const closed = await app.inject({
      method: 'POST',
      url: `/api/v1/reconciliations/${reconciliation.id}/close`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { countedCashCents: 5000, note: '关账' },
    });
    expect(closed.statusCode).toBe(200);
    const closedBody = closed.json() as {
      reconciliation: { status: string; closedAt: string | null };
    };
    expect(closedBody.reconciliation.status).toBe('closed');
    expect(closedBody.reconciliation.closedAt).not.toBeNull();

    const patchAfterClose = await app.inject({
      method: 'PATCH',
      url: `/api/v1/reconciliations/${reconciliation.id}/items/pos_card`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { channel: 'pos_card', correctedActualCents: 9000, reason: 'too late' },
    });
    expect(patchAfterClose.statusCode).toBe(409);

    const detail = await get(
      app,
      `/api/v1/stores/${session.storeId}/reconciliations/${date}`,
      session,
    );
    expect(detail.statusCode).toBe(200);
    expect(detail.json().reconciliation.status).toBe('closed');

    const list = await get(
      app,
      `/api/v1/stores/${session.storeId}/reconciliations?from=${date}&to=${date}`,
      session,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().reconciliations).toHaveLength(1);
  });

  it('creates, lists and deletes expenses', async () => {
    const date = todayInZone();
    const created = await post(
      app,
      `/api/v1/stores/${session.storeId}/expenses`,
      session,
      { date, category: 'food', amountCents: 2500, note: '蔬菜' },
    );
    expect(created.statusCode).toBe(201);
    const expense = created.json().expense as {
      id: string;
      date: string;
      category: string;
      amountCents: number;
      note: string | null;
    };
    expect(expense.amountCents).toBe(2500);
    expect(expense.category).toBe('food');

    const list = await get(
      app,
      `/api/v1/stores/${session.storeId}/expenses?from=${date}&to=${date}`,
      session,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json().expenses).toHaveLength(1);

    const invalidRange = await get(
      app,
      `/api/v1/stores/${session.storeId}/expenses?from=${date}&to=2020-01-01`,
      session,
    );
    expect(invalidRange.statusCode).toBe(400);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/expenses/${expense.id}`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ ok: true });

    const after = await get(
      app,
      `/api/v1/stores/${session.storeId}/expenses?from=${date}&to=${date}`,
      session,
    );
    expect(after.json().expenses).toHaveLength(0);
  });

  it('enforces store access, tenant isolation and roles', async () => {
    const date = todayInZone();
    await post(app, `/api/v1/stores/${session.storeId}/sales/import`, session, {
      date,
      rows: [{ channel: 'pos_card', grossCents: 1000, feesCents: 100, externalId: 'iso-1' }],
    });
    const recon = await post(
      app,
      `/api/v1/stores/${session.storeId}/reconciliations`,
      session,
      { date },
    );
    const reconciliationId = recon.json().reconciliation.id as string;

    const other = await registerOwner(app, { email: 'other-tenant@example.com' });

    const otherSales = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=${date}`,
      other,
    );
    expect(otherSales.statusCode).toBe(403);

    const otherImport = await post(
      app,
      `/api/v1/stores/${session.storeId}/sales/import`,
      other,
      { date, rows: [{ channel: 'pos_card', grossCents: 1, feesCents: 0 }] },
    );
    expect(otherImport.statusCode).toBe(403);

    const otherCorrect = await app.inject({
      method: 'PATCH',
      url: `/api/v1/reconciliations/${reconciliationId}/items/pos_card`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
      payload: { channel: 'pos_card', correctedActualCents: 1, reason: 'not mine' },
    });
    expect(otherCorrect.statusCode).toBe(404);

    const otherDashboard = await get(
      app,
      `/api/v1/stores/${session.storeId}/dashboard?from=${date}&to=${date}`,
      other,
    );
    expect(otherDashboard.statusCode).toBe(403);

    // Managers can read financial data when associated with the store.
    await db
      .update(memberships)
      .set({ role: 'manager', storeId: session.storeId })
      .where(eq(memberships.userId, session.userId));
    const managerSales = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=${date}`,
      session,
    );
    expect(managerSales.statusCode).toBe(200);

    await db
      .update(memberships)
      .set({ role: 'staff', storeId: session.storeId })
      .where(eq(memberships.userId, session.userId));
    const staffSales = await get(
      app,
      `/api/v1/stores/${session.storeId}/sales?from=${date}&to=${date}`,
      session,
    );
    expect(staffSales.statusCode).toBe(403);
  });
});
