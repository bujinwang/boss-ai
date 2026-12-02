import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  authHeaders,
  createTestApp,
  get,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

describe('organizations and stores', () => {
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

  it('returns the current organization with a single store', async () => {
    const org = await get(app, '/api/v1/organization', session);
    expect(org.statusCode).toBe(200);
    expect(org.json().storeCount).toBe(1);

    const stores = await get(app, '/api/v1/stores', session);
    expect(stores.statusCode).toBe(200);
    expect(stores.json().stores).toHaveLength(1);
    expect(stores.json().stores[0].id).toBe(session.storeId);
  });

  it('creates a second store and updates it', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/stores',
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { name: '西茂店', shortName: '西茂店', timezone: 'America/Edmonton' },
    });
    expect(created.statusCode).toBe(201);
    const storeId = created.json().store.id;

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/stores/${storeId}`,
      headers: authHeaders(session.cookie, session.orgId, session.storeId),
      payload: { shortName: '西茂' },
    });
    expect(updated.statusCode).toBe(200);

    const list = await get(app, '/api/v1/stores', session);
    expect(list.json().stores.map((s: { shortName: string }) => s.shortName)).toContain('西茂');
  });

  it('rejects anonymous access', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/organization' });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
  });

  it('does not leak stores between tenants', async () => {
    const other = await registerOwner(app, { email: 'other-tenant@example.com' });
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/stores/${session.storeId}`,
      headers: authHeaders(other.cookie, other.orgId, other.storeId),
    });
    expect(response.statusCode).toBe(403);
  });

  it('rejects state-changing requests without the CSRF header', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/stores',
      headers: { cookie: session.cookie, 'content-type': 'application/json' },
      payload: { name: 'X', shortName: 'X', timezone: 'America/Edmonton' },
    });
    expect(response.statusCode).toBe(403);
  });
});
