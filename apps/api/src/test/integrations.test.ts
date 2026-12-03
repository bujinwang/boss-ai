import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { dailySales, integrations } from '../db/schema';
import { encryptSecret } from '../lib/crypto';
import {
  createTestApp,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Square payment sync', () => {
  let app: FastifyInstance;
  let session: TestSession;
  const originalSquareEnabled = config.squareEnabled;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    config.squareEnabled = true;
    await resetDatabase();
    session = await registerOwner(app);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    config.squareEnabled = originalSquareEnabled;
  });

  afterAll(async () => {
    await app.close();
  });

  async function connectSquare() {
    await db.insert(integrations).values({
      organizationId: session.orgId,
      storeId: session.storeId,
      provider: 'square',
      status: 'connected',
      accessTokenEncrypted: encryptSecret('sandbox-access-token'),
      metadata: { locationId: 'LOC1' },
    });
  }

  it('queries and attributes payments to the store local day across pages', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/v2/locations')) {
        return jsonResponse({ locations: [{ id: 'LOC1', name: '市中心店' }] });
      }
      if (url.includes('/v2/payments')) {
        const cursor = new URL(url).searchParams.get('cursor');
        if (!cursor) {
          return jsonResponse({
            payments: [
              {
                id: 'p1',
                created_at: '2025-06-02T05:30:00Z',
                amount_money: { amount: 1_000 },
                processing_fee: [{ amount_money: { amount: 29 } }],
                source_type: 'CARD',
              },
            ],
            cursor: 'page-2',
          });
        }
        return jsonResponse({
          payments: [
            {
              id: 'p2',
              created_at: '2025-06-02T06:30:00Z',
              amount_money: { amount: 2_000 },
              source_type: 'CASH',
              cash_details: {},
            },
          ],
        });
      }
      throw new Error(`Unexpected Square request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    await connectSquare();

    const response = await post(app, '/api/v1/integrations/square/sync', session, {
      storeId: session.storeId,
      from: '2025-06-01',
      to: '2025-06-02',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().imported).toBe(2);

    const paymentCalls = calls.filter((url) => url.includes('/v2/payments'));
    expect(paymentCalls).toHaveLength(2);
    const firstPage = new URL(paymentCalls[0]);
    // June 1 00:00–June 3 00:00 in Edmonton (MDT, UTC-6).
    expect(firstPage.searchParams.get('begin_time')).toBe('2025-06-01T06:00:00.000Z');
    expect(firstPage.searchParams.get('end_time')).toBe('2025-06-03T06:00:00.000Z');
    expect(firstPage.searchParams.get('location_id')).toBe('LOC1');
    expect(new URL(paymentCalls[1]).searchParams.get('cursor')).toBe('page-2');

    const rows = await db
      .select()
      .from(dailySales)
      .orderBy(asc(dailySales.externalId));
    expect(
      rows.map((row) => ({
        externalId: row.externalId,
        date: row.date,
        channel: row.channel,
        grossCents: row.grossCents,
        feesCents: row.feesCents,
        netCents: row.netCents,
      })),
    ).toEqual([
      {
        externalId: 'p1',
        // 05:30Z is 23:30 the previous day in Edmonton.
        date: '2025-06-01',
        channel: 'pos_card',
        grossCents: 1_000,
        feesCents: 29,
        netCents: 971,
      },
      {
        externalId: 'p2',
        date: '2025-06-02',
        channel: 'pos_cash',
        grossCents: 2_000,
        feesCents: 0,
        netCents: 2_000,
      },
    ]);

    const [integration] = await db
      .select()
      .from(integrations)
      .where(eq(integrations.storeId, session.storeId));
    expect(integration?.status).toBe('connected');
    expect(integration?.lastSyncAt).not.toBeNull();
  });

  it('marks the integration as errored when Square fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Square sandbox unreachable');
      }),
    );
    await connectSquare();

    const response = await post(app, '/api/v1/integrations/square/sync', session, {
      storeId: session.storeId,
      from: '2025-06-01',
      to: '2025-06-02',
    });
    expect(response.statusCode).toBe(500);

    const [integration] = await db
      .select()
      .from(integrations)
      .where(eq(integrations.storeId, session.storeId));
    expect(integration?.status).toBe('error');
    expect(integration?.lastError).toContain('Square sandbox unreachable');
  });
});
