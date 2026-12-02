import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  authHeaders,
  createTestApp,
  registerOwner,
  resetDatabase,
} from './helpers';

describe('auth and invitations', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns the session for the current cookie and clears it on logout', async () => {
    const session = await registerOwner(app);
    const current = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: authHeaders(session.cookie),
    });
    expect(current.statusCode).toBe(200);
    expect(current.json().session.user.email).toBe(session.session.user.email);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: authHeaders(session.cookie),
    });
    expect(logout.statusCode).toBe(200);

    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: session.cookie },
    });
    expect(after.json().session).toBeNull();
  });

  it('rejects a wrong password with a stable error envelope', async () => {
    const session = await registerOwner(app);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/json' },
      payload: { email: session.session.user.email, password: 'wrong-password-123' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
    expect(response.json().error.requestId).toBeTruthy();
  });

  it('adds an existing account to an organization instead of failing the invite', async () => {
    const owner = await registerOwner(app);
    const existing = await registerOwner(app, { email: 'existing-member@example.com' });

    const invite = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invite',
      headers: authHeaders(owner.cookie, owner.orgId, owner.storeId),
      payload: {
        email: 'existing-member@example.com',
        role: 'staff',
        storeId: owner.storeId,
        staffName: '新员工',
      },
    });
    expect(invite.statusCode).toBe(201);
    expect(invite.json().added).toBe(true);

    const session = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: authHeaders(existing.cookie),
    });
    const memberships = session.json().session.memberships as { organizationId: string }[];
    expect(memberships.map((m) => m.organizationId)).toContain(owner.orgId);

    const asOwner = await app.inject({
      method: 'GET',
      url: '/api/v1/members',
      headers: authHeaders(owner.cookie, owner.orgId, owner.storeId),
    });
    expect(
      (asOwner.json().members as { email: string }[]).some(
        (m) => m.email === 'existing-member@example.com',
      ),
    ).toBe(true);
  });

  it('rejects requests from an unknown origin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        origin: 'https://evil.example',
        'x-requested-with': 'XMLHttpRequest',
        'content-type': 'application/json',
      },
      payload: { email: 'x@example.com', password: 'whatever-12' },
    });
    expect(response.statusCode).toBe(403);
  });
});
