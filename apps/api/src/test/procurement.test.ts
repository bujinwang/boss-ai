import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  createTestApp,
  get,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';
import { addDays, todayInZone } from '../lib/dates';

interface SkuRecord {
  id: string;
  name: string;
  unit: string;
}

interface PurchaseOrderRecord {
  id: string;
  number: string;
  status: string;
  orderedAt: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  lines: {
    id: string;
    skuId: string;
    skuName: string;
    qty: number;
    unit: string;
    unitCostCents: number;
    receivedQty: number;
  }[];
}

describe('procurement, payables and forecast', () => {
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

  async function createSupplier(actor: TestSession, overrides: Record<string, unknown> = {}) {
    const response = await post(app, '/api/v1/suppliers', actor, {
      name: 'Sysco Edmonton',
      termsDays: 30,
      earlyPayDiscountPct: 2,
      ...overrides,
    });
    expect(response.statusCode).toBe(201);
    return response.json().supplier as {
      id: string;
      name: string;
      termsDays: number;
      earlyPayDiscountPct: number;
    };
  }

  async function createSku(actor: TestSession, overrides: Record<string, unknown> = {}) {
    const response = await post(app, `/api/v1/stores/${actor.storeId}/skus`, actor, {
      name: '牛肉',
      category: 'ingredient',
      unit: 'kg',
      onHand: 0,
      safetyStock: 5,
      unitCostCents: 1000,
      dailyUsage: 1,
      ...overrides,
    });
    expect(response.statusCode).toBe(201);
    return response.json().sku as SkuRecord;
  }

  async function createDraftPo(
    actor: TestSession,
    supplierId: string,
    lines: { skuId: string; qty: number; unitCostCents: number }[],
    taxRatePct = 5,
  ) {
    const response = await post(
      app,
      `/api/v1/stores/${actor.storeId}/purchase-orders`,
      actor,
      { supplierId, taxRatePct, lines },
    );
    expect(response.statusCode).toBe(201);
    return response.json().purchaseOrder as PurchaseOrderRecord;
  }

  async function sendPo(actor: TestSession, poId: string) {
    return post(app, `/api/v1/purchase-orders/${poId}/send`, actor);
  }

  function receivePo(
    actor: TestSession,
    poId: string,
    lines: { lineId: string; receivedQty: number }[],
  ) {
    return post(app, `/api/v1/purchase-orders/${poId}/receive`, actor, { lines });
  }

  it('creates purchase orders with computed totals and sequence numbers', async () => {
    const supplier = await createSupplier(session);
    const beef = await createSku(session, { name: '牛肉', unit: 'kg' });
    const sauce = await createSku(session, { name: '酱料', unit: 'L' });

    const first = await createDraftPo(session, supplier.id, [
      { skuId: beef.id, qty: 2, unitCostCents: 1000 },
      { skuId: sauce.id, qty: 1.5, unitCostCents: 500 },
    ]);

    expect(first.status).toBe('draft');
    expect(first.subtotalCents).toBe(2750);
    expect(first.taxCents).toBe(138);
    expect(first.totalCents).toBe(2888);
    expect(first.lines).toHaveLength(2);
    expect(first.lines.map((line) => line.skuName).sort()).toEqual(['牛肉', '酱料']);
    expect(first.lines.find((line) => line.skuId === sauce.id)?.unit).toBe('L');

    const day = todayInZone('America/Edmonton').replace(/-/g, '');
    expect(first.number).toBe(`PO-${day}-0001`);

    const second = await createDraftPo(session, supplier.id, [
      { skuId: beef.id, qty: 1, unitCostCents: 1000 },
    ]);
    expect(second.number).toBe(`PO-${day}-0002`);
  });

  it('sends and fully receives a purchase order, updating stock and creating a payable', async () => {
    const supplier = await createSupplier(session, {
      termsDays: 15,
      earlyPayDiscountPct: 2,
    });
    const sku = await createSku(session, { name: '牛肉', onHand: 0 });
    const po = await createDraftPo(session, supplier.id, [
      { skuId: sku.id, qty: 10, unitCostCents: 1000 },
    ]);

    const sent = await sendPo(session, po.id);
    expect(sent.statusCode).toBe(200);
    expect(sent.json().purchaseOrder.status).toBe('sent');
    expect(sent.json().purchaseOrder.orderedAt).toBeTruthy();

    const received = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 10 },
    ]);
    expect(received.statusCode).toBe(200);
    const body = received.json();
    expect(body.purchaseOrder.status).toBe('received');
    expect(body.purchaseOrder.lines[0].receivedQty).toBe(10);
    expect(body.receipt.varianceCents).toBe(0);
    expect(body.receipt.lines[0].receivedQty).toBe(10);

    expect(body.payable.amountCents).toBe(10500);
    expect(body.payable.dueDate).toBe(
      addDays(todayInZone('America/Edmonton'), 15),
    );
    expect(body.payable.earlyDiscountCents).toBe(210);

    const skuList = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    const stored = (skuList.json().skus as { id: string; onHand: number }[]).find(
      (row) => row.id === sku.id,
    );
    expect(stored?.onHand).toBe(10);

    const unpaid = await get(
      app,
      `/api/v1/stores/${session.storeId}/payables?status=unpaid`,
      session,
    );
    expect(unpaid.statusCode).toBe(200);
    expect(unpaid.json().payables).toHaveLength(1);
    expect(unpaid.json().payables[0].supplierName).toBe(supplier.name);

    const again = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 1 },
    ]);
    expect(again.statusCode).toBe(409);
  });

  it('tracks partial then full receipt status and payables', async () => {
    const supplier = await createSupplier(session, {
      termsDays: 30,
      earlyPayDiscountPct: 0,
    });
    const sku = await createSku(session, { name: '面粉', onHand: 0 });
    const po = await createDraftPo(session, supplier.id, [
      { skuId: sku.id, qty: 10, unitCostCents: 1000 },
    ]);
    await sendPo(session, po.id);

    const partial = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 4 },
    ]);
    expect(partial.statusCode).toBe(200);
    expect(partial.json().purchaseOrder.status).toBe('partially_received');
    expect(partial.json().receipt.varianceCents).toBe(-6000);
    expect(partial.json().payable.amountCents).toBe(4200);

    const complete = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 6 },
    ]);
    expect(complete.statusCode).toBe(200);
    expect(complete.json().purchaseOrder.status).toBe('received');
    expect(complete.json().purchaseOrder.lines[0].receivedQty).toBe(10);
    expect(complete.json().receipt.varianceCents).toBe(0);
    expect(complete.json().payable.amountCents).toBe(6300);

    const skuList = await get(app, `/api/v1/stores/${session.storeId}/skus`, session);
    const stored = (skuList.json().skus as { id: string; onHand: number }[]).find(
      (row) => row.id === sku.id,
    );
    expect(stored?.onHand).toBe(10);

    const unpaid = await get(
      app,
      `/api/v1/stores/${session.storeId}/payables?status=unpaid`,
      session,
    );
    const amounts = (unpaid.json().payables as { amountCents: number }[]).map(
      (row) => row.amountCents,
    );
    expect(amounts.sort((a, b) => a - b)).toEqual([4200, 6300]);

    const overReceive = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 1 },
    ]);
    expect(overReceive.statusCode).toBe(409);
  });

  it('marks payables as paid and refuses payables from another tenant', async () => {
    const supplier = await createSupplier(session);
    const sku = await createSku(session, { onHand: 0 });
    const po = await createDraftPo(session, supplier.id, [
      { skuId: sku.id, qty: 3, unitCostCents: 1000 },
    ]);
    await sendPo(session, po.id);
    const received = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 3 },
    ]);
    expect(received.statusCode).toBe(200);
    const payableId = received.json().payable.id;

    const paid = await post(app, '/api/v1/payables/pay', session, {
      payableIds: [payableId],
      method: 'eft',
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().paid).toBe(1);

    const paidList = await get(
      app,
      `/api/v1/stores/${session.storeId}/payables?status=paid`,
      session,
    );
    expect(paidList.json().payables).toHaveLength(1);
    expect(paidList.json().payables[0].paidAt).toBeTruthy();

    const unpaidList = await get(
      app,
      `/api/v1/stores/${session.storeId}/payables?status=unpaid`,
      session,
    );
    expect(unpaidList.json().payables).toHaveLength(0);

    const other = await registerOwner(app, { email: 'payables-other@example.com' });
    const foreignPay = await post(app, '/api/v1/payables/pay', other, {
      payableIds: [payableId],
    });
    expect(foreignPay.statusCode).toBe(404);
    expect(foreignPay.json().error.code).toBe('NOT_FOUND');
  });

  it('returns reorder suggestions and expiry risk in the forecast', async () => {
    const risky = await createSku(session, {
      name: '鲜奶',
      onHand: 1,
      safetyStock: 5,
      dailyUsage: 2,
      expiryDate: addDays(todayInZone(), 1),
    });
    await createSku(session, {
      name: '包材',
      onHand: 100,
      safetyStock: 5,
      dailyUsage: 1,
      expiryDate: addDays(todayInZone(), 60),
    });

    const response = await get(
      app,
      `/api/v1/stores/${session.storeId}/procurement/forecast`,
      session,
    );
    expect(response.statusCode).toBe(200);
    const forecast = response.json().forecast as {
      skuId: string;
      needsReorder: boolean;
      suggestedQuantity: number;
      projectedDaysOfCover: number | null;
      expiry: { level: string; daysLeft: number | null };
    }[];

    const riskyItem = forecast.find((item) => item.skuId === risky.id);
    expect(riskyItem).toBeTruthy();
    expect(riskyItem?.needsReorder).toBe(true);
    expect(riskyItem?.suggestedQuantity).toBeGreaterThan(0);
    expect(riskyItem?.projectedDaysOfCover).toBe(0.5);
    expect(riskyItem?.expiry.level).toBe('critical');
    expect(forecast[0].skuId).toBe(risky.id);

    const healthyItem = forecast.find((item) => item.skuId !== risky.id);
    expect(healthyItem?.needsReorder).toBe(false);
  });

  it('isolates purchase orders, payables and forecasts between tenants', async () => {
    const supplier = await createSupplier(session);
    const sku = await createSku(session, { onHand: 0 });
    const po = await createDraftPo(session, supplier.id, [
      { skuId: sku.id, qty: 2, unitCostCents: 1000 },
    ]);
    await sendPo(session, po.id);
    const received = await receivePo(session, po.id, [
      { lineId: po.lines[0].id, receivedQty: 2 },
    ]);
    const payableId = received.json().payable.id;

    const other = await registerOwner(app, { email: 'procurement-tenant-b@example.com' });

    const crossStore = await get(
      app,
      `/api/v1/stores/${session.storeId}/purchase-orders`,
      other,
    );
    expect(crossStore.statusCode).toBe(403);

    const crossSend = await sendPo(other, po.id);
    expect(crossSend.statusCode).toBe(404);

    const ownOrders = await get(
      app,
      `/api/v1/stores/${other.storeId}/purchase-orders`,
      other,
    );
    expect(ownOrders.statusCode).toBe(200);
    expect(ownOrders.json().purchaseOrders).toHaveLength(0);

    const otherSku = await createSku(other, { name: '他店原料' });
    const crossSupplier = await post(
      app,
      `/api/v1/stores/${other.storeId}/purchase-orders`,
      other,
      {
        supplierId: supplier.id,
        taxRatePct: 5,
        lines: [{ skuId: otherSku.id, qty: 1, unitCostCents: 1000 }],
      },
    );
    expect(crossSupplier.statusCode).toBe(404);

    const crossSku = await post(
      app,
      `/api/v1/stores/${other.storeId}/purchase-orders`,
      other,
      {
        supplierId: (await createSupplier(other, { name: '他店供应商' })).id,
        taxRatePct: 5,
        lines: [{ skuId: sku.id, qty: 1, unitCostCents: 1000 }],
      },
    );
    expect(crossSku.statusCode).toBe(404);

    const foreignPay = await post(app, '/api/v1/payables/pay', other, {
      payableIds: [payableId],
    });
    expect(foreignPay.statusCode).toBe(404);

    const otherPayables = await get(
      app,
      `/api/v1/stores/${other.storeId}/payables?status=all`,
      other,
    );
    expect(otherPayables.json().payables).toHaveLength(0);

    const otherForecast = await get(
      app,
      `/api/v1/stores/${other.storeId}/procurement/forecast`,
      other,
    );
    expect(otherForecast.json().forecast).toHaveLength(1);
    expect(otherForecast.json().forecast[0].skuId).toBe(otherSku.id);
  });
});
