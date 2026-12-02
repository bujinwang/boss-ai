import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import Stripe from 'stripe';
import { config } from '../config';
import { db } from '../db/client';
import { memberships, organizations } from '../db/schema';
import {
  createTestApp,
  get,
  post,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

const originalStripeKey = config.STRIPE_SECRET_KEY;
const originalStripeWebhookSecret = config.STRIPE_WEBHOOK_SECRET;
const originalSquareWebhookKey = config.SQUARE_WEBHOOK_SIGNATURE_KEY;

describe('billing and integrations', () => {
  let app: FastifyInstance;
  let session: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    config.STRIPE_SECRET_KEY = originalStripeKey;
    config.STRIPE_WEBHOOK_SECRET = originalStripeWebhookSecret;
    config.SQUARE_WEBHOOK_SIGNATURE_KEY = originalSquareWebhookKey;
    await resetDatabase();
    session = await registerOwner(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns billing status for the owner', async () => {
    const response = await get(app, '/api/v1/billing', session);
    expect(response.statusCode).toBe(200);
    const status = response.json();
    expect(status.plan).toBe('trial');
    expect(status.storeCount).toBe(1);
    expect(status.monthlyTotalCents).toBe(7900);
    expect(status.stripeCustomerId).toBeNull();
  });

  it('rejects billing access for non-owners', async () => {
    await db
      .update(memberships)
      .set({ role: 'staff' })
      .where(eq(memberships.userId, session.userId));

    const response = await get(app, '/api/v1/billing', session);
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN');
  });

  it('rejects anonymous billing access', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/billing' });
    expect(response.statusCode).toBe(401);
  });

  it('returns 503 for checkout and portal when Stripe is not configured', async () => {
    const checkout = await post(app, '/api/v1/billing/checkout', session, {
      interval: 'monthly',
      successUrl: 'https://example.com/billing/success',
      cancelUrl: 'https://example.com/billing/cancel',
    });
    expect(checkout.statusCode).toBe(503);
    expect(checkout.json().error.code).toBe('NOT_CONFIGURED');

    const portal = await post(app, '/api/v1/billing/portal', session, {});
    expect(portal.statusCode).toBe(503);
    expect(portal.json().error.code).toBe('NOT_CONFIGURED');
  });

  it('lists integrations for the active organization without secrets', async () => {
    const response = await get(app, '/api/v1/integrations', session);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ integrations: [] });
  });

  it('forbids staff from managing Square integrations', async () => {
    await db
      .update(memberships)
      .set({ role: 'staff' })
      .where(eq(memberships.userId, session.userId));

    const connect = await get(
      app,
      `/api/v1/integrations/square/connect?storeId=${session.storeId}`,
      session,
    );
    expect(connect.statusCode).toBe(403);

    const sync = await post(app, '/api/v1/integrations/square/sync', session, {
      storeId: session.storeId,
      from: '2025-01-01',
      to: '2025-01-31',
    });
    expect(sync.statusCode).toBe(403);
  });

  it('redirects Square connect with a config error and 503s sync when unconfigured', async () => {
    const connect = await get(
      app,
      `/api/v1/integrations/square/connect?storeId=${session.storeId}`,
      session,
    );
    expect(connect.statusCode).toBe(302);
    expect(connect.headers.location).toContain('square=error');
    expect(connect.headers.location).toContain('not_configured');

    const sync = await post(app, '/api/v1/integrations/square/sync', session, {
      storeId: session.storeId,
      from: '2025-01-01',
      to: '2025-01-31',
    });
    expect(sync.statusCode).toBe(503);
    expect(sync.json().error.code).toBe('NOT_CONFIGURED');
  });

  it('verifies Square webhook signatures against the raw body', async () => {
    const key = 'square_test_signature_key';
    config.SQUARE_WEBHOOK_SIGNATURE_KEY = key;
    const payload = JSON.stringify({ type: 'payment.created', data: { object: { id: 'pay_1' } } });
    const notificationUrl = `${config.APP_URL.replace(/\/+$/, '')}/api/v1/integrations/square/webhook`;
    const signature = createHmac('sha256', key)
      .update(`${notificationUrl}${payload}`)
      .digest('base64');

    const accepted = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/square/webhook',
      headers: {
        'content-type': 'application/json',
        'x-square-hmacsha256-signature': signature,
      },
      payload,
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ ok: true });

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/square/webhook',
      headers: {
        'content-type': 'application/json',
        'x-square-hmacsha256-signature': 'not-a-valid-signature',
      },
      payload,
    });
    expect(rejected.statusCode).toBe(401);
  });

  it('rejects Stripe webhooks with a bad signature', async () => {
    config.STRIPE_SECRET_KEY = 'sk_test_webhook_dummy';
    config.STRIPE_WEBHOOK_SECRET = 'whsec_bossai_test_secret';

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/stripe/webhook',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=deadbeef',
      },
      payload: JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed' }),
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('BAD_REQUEST');
  });

  it('upgrades the organization when a signed checkout webhook arrives', async () => {
    const secret = 'whsec_bossai_test_secret';
    config.STRIPE_SECRET_KEY = 'sk_test_webhook_dummy';
    config.STRIPE_WEBHOOK_SECRET = secret;

    const payload = JSON.stringify({
      id: 'evt_test_checkout',
      object: 'event',
      api_version: '2025-08-27.basil',
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      pending_webhooks: 0,
      request: { id: null, idempotency_key: null },
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          object: 'checkout.session',
          mode: 'subscription',
          customer: 'cus_test_1',
          subscription: 'sub_test_1',
          client_reference_id: session.orgId,
          payment_status: 'paid',
          metadata: { organizationId: session.orgId },
        },
      },
    });

    const stripe = new Stripe('sk_test_webhook_dummy');
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/stripe/webhook',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature,
      },
      payload,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, session.orgId))
      .limit(1);
    expect(org?.plan).toBe('pro');
    expect(org?.subscriptionStatus).toBe('active');
    expect(org?.stripeCustomerId).toBe('cus_test_1');
    expect(org?.stripeSubscriptionId).toBe('sub_test_1');
  });
});
