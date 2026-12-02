import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  authHeaders,
  createTestApp,
  get,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';
import { addDays, todayInZone } from '../lib/dates';

describe('inventory and suppliers', () => {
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

  function request(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    actor: TestSession = session,
    payload?: unknown,
  ) {
    return app.inject({
      method,
      url,
      headers: authHeaders(actor.cookie, actor.orgId, actor.storeId),
      ...(payload === undefined ? {} : { payload: payload as never }),
    });
  }

  async function createSku(actor: TestSession, overrides: Record<string, unknown> = {}) {
    const response = await request('POST', `/api/v1/stores/${actor.storeId}/skus`, actor, {
      name: '牛肉',
      category: 'ingredient',
      unit: 'kg',
      onHand: 10,
      safetyStock: 5,
      unitCostCents: 1200,
      dailyUsage: 2,
      ...overrides,
    });
    expect(response.statusCode).toBe(201);
    return response.json().sku as { id: string; name: string; onHand: number };
  }

  it('creates, lists, updates and soft-deletes a SKU', async () => {
    const created = await request('POST', `/api/v1/stores/${session.storeId}/skus`, session, {
      name: '珍珠',
      category: 'ingredient',
      unit: 'kg',
      onHand: 10,
      safetyStock: 4,
      unitCostCents: 850,
      dailyUsage: 1.5,
      expiryDate: addDays(todayInZone(), 20),
    });
    expect(created.statusCode).toBe(201);
    const sku = created.json().sku;
    expect(sku.name).toBe('珍珠');
    expect(sku.onHand).toBe(10);
    expect(sku.unitCostCents).toBe(850);

    const list = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    expect(list.statusCode).toBe(200);
    expect(list.json().skus.map((row: { id: string }) => row.id)).toContain(sku.id);

    const patched = await request(
      'PATCH',
      `/api/v1/stores/${session.storeId}/skus/${sku.id}`,
      session,
      { name: '黑糖珍珠', onHand: 7.5 },
    );
    expect(patched.statusCode).toBe(200);
    expect(patched.json().sku.name).toBe('黑糖珍珠');
    expect(patched.json().sku.onHand).toBe(7.5);

    const deleted = await request(
      'DELETE',
      `/api/v1/stores/${session.storeId}/skus/${sku.id}`,
      session,
    );
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ ok: true });

    const afterDelete = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    expect(afterDelete.json().skus.map((row: { id: string }) => row.id)).not.toContain(sku.id);
  });

  it('records an inventory count, updates onHand and returns variances', async () => {
    const first = await createSku(session, { name: '牛奶', onHand: 10 });
    const second = await createSku(session, { name: '糖浆', onHand: 5 });

    const counted = await request(
      'POST',
      `/api/v1/stores/${session.storeId}/inventory-counts`,
      session,
      {
        lines: [
          { skuId: first.id, countedQty: 8 },
          { skuId: second.id, countedQty: 7, note: '补记' },
        ],
      },
    );
    expect(counted.statusCode).toBe(201);
    const body = counted.json();
    expect(body.count.lines).toHaveLength(2);

    const variances = new Map(
      (body.variances as { skuId: string; varianceQty: number }[]).map((row) => [
        row.skuId,
        row.varianceQty,
      ]),
    );
    expect(variances.get(first.id)).toBe(-2);
    expect(variances.get(second.id)).toBe(2);

    const list = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    const onHand = new Map(
      (list.json().skus as { id: string; onHand: number }[]).map((row) => [row.id, row.onHand]),
    );
    expect(onHand.get(first.id)).toBe(8);
    expect(onHand.get(second.id)).toBe(7);

    const counts = await get(
      app,
      `/api/v1/stores/${session.storeId}/inventory-counts?limit=20`,
      session,
    );
    expect(counts.statusCode).toBe(200);
    expect(counts.json().counts).toHaveLength(1);
    expect(counts.json().counts[0].lines).toHaveLength(2);
  });

  it('rejects inventory counts for SKUs from another store', async () => {
    const other = await registerOwner(app, { email: 'other-store@example.com' });
    const otherSku = await createSku(other, { name: '别家原料' });

    const response = await request(
      'POST',
      `/api/v1/stores/${session.storeId}/inventory-counts`,
      session,
      { lines: [{ skuId: otherSku.id, countedQty: 1 }] },
    );
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
  });

  it('returns low-stock and expiry alerts', async () => {
    const risky = await createSku(session, {
      name: '鲜奶',
      onHand: 2,
      safetyStock: 5,
      dailyUsage: 1,
      expiryDate: addDays(todayInZone(), 1),
    });
    await createSku(session, {
      name: '包材',
      onHand: 100,
      safetyStock: 5,
      dailyUsage: 1,
    });

    const response = await get(
      app,
      `/api/v1/stores/${session.storeId}/inventory/alerts`,
      session,
    );
    expect(response.statusCode).toBe(200);
    const alerts = response.json().alerts as {
      code: string;
      severity: string;
      skuId?: string;
    }[];
    expect(alerts.some((alert) => alert.code === 'low_stock')).toBe(true);
    expect(alerts.some((alert) => alert.code.startsWith('expiry'))).toBe(true);
    expect(alerts.every((alert) => alert.skuId === risky.id)).toBe(true);
    expect(alerts.some((alert) => alert.severity === 'danger')).toBe(true);
  });

  it('creates, updates and soft-deletes suppliers', async () => {
    const created = await post(app, '/api/v1/suppliers', session, {
      name: 'Sysco Edmonton',
      email: 'orders@sysco.example',
      phone: '780-555-0100',
      termsDays: 30,
      earlyPayDiscountPct: 2,
    });
    expect(created.statusCode).toBe(201);
    const supplier = created.json().supplier;
    expect(supplier.termsDays).toBe(30);
    expect(supplier.earlyPayDiscountPct).toBe(2);

    const list = await get(app, '/api/v1/suppliers', session);
    expect(list.statusCode).toBe(200);
    expect(list.json().suppliers.map((row: { id: string }) => row.id)).toContain(supplier.id);

    const patched = await request('PATCH', `/api/v1/suppliers/${supplier.id}`, session, {
      termsDays: 45,
      phone: '780-555-0199',
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().supplier.termsDays).toBe(45);

    const deleted = await request('DELETE', `/api/v1/suppliers/${supplier.id}`, session);
    expect(deleted.statusCode).toBe(200);
    const afterDelete = await get(app, '/api/v1/suppliers', session);
    expect(
      afterDelete.json().suppliers.map((row: { id: string }) => row.id),
    ).not.toContain(supplier.id);
  });

  it('isolates SKUs, counts, alerts and suppliers between tenants', async () => {
    await createSku(session, { name: '本店原料' });
    const other = await registerOwner(app, { email: 'tenant-b@example.com' });
    await createSku(other, { name: '他店原料' });

    const own = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    expect(own.json().skus).toHaveLength(1);
    expect(own.json().skus[0].name).toBe('本店原料');

    const crossStore = await get(app, `/api/v1/stores/${other.storeId}/skus`, session);
    expect(crossStore.statusCode).toBe(403);

    const otherAlerts = await get(
      app,
      `/api/v1/stores/${other.storeId}/inventory/alerts`,
      session,
    );
    expect(otherAlerts.statusCode).toBe(403);

    const otherSuppliers = await get(app, '/api/v1/suppliers', other);
    expect(otherSuppliers.json().suppliers).toHaveLength(0);
  });
});
