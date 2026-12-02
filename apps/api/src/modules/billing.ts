import type { FastifyInstance } from 'fastify';
import { count, eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { BillingStatusSchema, CreateCheckoutSchema, type OrgPlan } from '@bossai/shared';
import { requireRole } from '../auth/context';
import { config } from '../config';
import { db } from '../db/client';
import { organizations, stores } from '../db/schema';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import {
  constructStripeEvent,
  createStripeClient,
  isStripeBillingConfigured,
  objectId,
  planForSubscriptionStatus,
  stripePriceIdFor,
} from '../services/stripe-billing';

const MONTHLY_PRICE_PER_STORE_CENTS = 7900;

interface OrganizationPatch {
  plan?: OrgPlan;
  subscriptionStatus?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  updatedAt: Date;
}

function headerValue(value: string | string[] | undefined): string | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

async function findOrganizationIdByCustomer(customerId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.stripeCustomerId, customerId))
    .limit(1);
  return row?.id ?? null;
}

async function applyOrganizationPatch(
  organizationId: string,
  patch: OrganizationPatch,
): Promise<void> {
  await db
    .update(organizations)
    .set(patch)
    .where(eq(organizations.id, organizationId));
}

export async function registerBillingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/billing', async (request) => {
    const auth = requireRole(request, ['owner']);
    const organizationId = auth.activeOrg.organizationId;

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw Errors.notFound('组织不存在');

    const [{ value: storeCount }] = await db
      .select({ value: count() })
      .from(stores)
      .where(eq(stores.organizationId, organizationId));
    const countValue = Number(storeCount);

    return BillingStatusSchema.parse({
      plan: org.plan,
      trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
      stripeCustomerId: org.stripeCustomerId,
      subscriptionStatus: org.subscriptionStatus,
      storeCount: countValue,
      monthlyTotalCents: countValue * MONTHLY_PRICE_PER_STORE_CENTS,
    });
  });

  app.post('/billing/checkout', async (request) => {
    const auth = requireRole(request, ['owner']);
    const input = parseInput(CreateCheckoutSchema, request.body);

    const priceId = stripePriceIdFor(input.interval);
    if (!isStripeBillingConfigured(input.interval) || !priceId) {
      throw Errors.notConfigured('Stripe 账单');
    }

    const organizationId = auth.activeOrg.organizationId;
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw Errors.notFound('组织不存在');

    const [{ value: storeCount }] = await db
      .select({ value: count() })
      .from(stores)
      .where(eq(stores.organizationId, organizationId));
    const quantity = Math.max(1, Number(storeCount));

    const stripe = createStripeClient();

    let customerId = org.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: auth.user.email,
        name: org.name,
        metadata: { organizationId },
      });
      customerId = customer.id;
      await db
        .update(organizations)
        .set({ stripeCustomerId: customerId, updatedAt: new Date() })
        .where(eq(organizations.id, organizationId));
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      // Stripe prices are per store; bill one unit per store.
      line_items: [{ price: priceId, quantity }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: organizationId,
      metadata: { organizationId },
      subscription_data: { metadata: { organizationId } },
    });

    if (!session.url) throw new Error('Stripe did not return a checkout URL');

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'billing.checkout',
      entityType: 'organization',
      entityId: organizationId,
      metadata: { interval: input.interval, sessionId: session.id },
      ip: request.ip,
      requestId: request.id,
    });

    return { url: session.url };
  });

  app.post('/billing/portal', async (request) => {
    const auth = requireRole(request, ['owner']);
    if (!config.STRIPE_SECRET_KEY) throw Errors.notConfigured('Stripe 账单');

    const organizationId = auth.activeOrg.organizationId;
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw Errors.notFound('组织不存在');
    if (!org.stripeCustomerId) {
      throw Errors.badRequest('尚未创建订阅，请先升级到专业版');
    }

    const stripe = createStripeClient();
    const portal = await stripe.billingPortal.sessions.create({
      customer: org.stripeCustomerId,
      return_url: `${config.APP_URL.replace(/\/+$/, '')}/settings?tab=billing`,
    });
    if (!portal.url) throw new Error('Stripe did not return a portal URL');

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'billing.portal',
      entityType: 'organization',
      entityId: organizationId,
      ip: request.ip,
      requestId: request.id,
    });

    return { url: portal.url };
  });

  // Stripe webhooks are unauthenticated but signature-verified with the raw body.
  app.post('/integrations/stripe/webhook', async (request) => {
    const rawBody = request.rawBody;
    if (!rawBody) throw Errors.badRequest('缺少 Webhook 请求体');
    const signature = headerValue(request.headers['stripe-signature']);
    if (!signature) throw Errors.badRequest('缺少 Webhook 签名');

    const event = constructStripeEvent(rawBody, signature);

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId = session.metadata?.organizationId ?? session.client_reference_id ?? null;
      const paid =
        session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
      // Async payment methods can complete checkout before funds settle; the
      // subscription.updated webhook is the authoritative state in that case.
      if (organizationId && paid) {
        const customerId = objectId(session.customer);
        const subscriptionId = objectId(session.subscription);
        const patch: OrganizationPatch = {
          plan: 'pro',
          subscriptionStatus: 'active',
          updatedAt: new Date(),
        };
        if (customerId) patch.stripeCustomerId = customerId;
        if (subscriptionId) patch.stripeSubscriptionId = subscriptionId;
        await applyOrganizationPatch(organizationId, patch);
        await recordAudit({
          organizationId,
          action: 'billing.webhook.checkout_completed',
          entityType: 'organization',
          entityId: organizationId,
          metadata: { customerId, subscriptionId },
        });
      }
    } else if (
      event.type === 'customer.subscription.updated' ||
      event.type === 'customer.subscription.deleted'
    ) {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = objectId(subscription.customer);
      const organizationId =
        subscription.metadata?.organizationId ??
        (customerId ? await findOrganizationIdByCustomer(customerId) : null);

      if (organizationId) {
        const deleted = event.type === 'customer.subscription.deleted';
        const subscriptionStatus = deleted ? 'canceled' : subscription.status;
        const patch: OrganizationPatch = {
          subscriptionStatus,
          stripeSubscriptionId: deleted ? null : subscription.id,
          updatedAt: new Date(),
        };
        const plan = deleted ? 'suspended' : planForSubscriptionStatus(subscription.status);
        if (plan) patch.plan = plan;
        if (customerId) patch.stripeCustomerId = customerId;

        await applyOrganizationPatch(organizationId, patch);
        await recordAudit({
          organizationId,
          action: deleted
            ? 'billing.webhook.subscription_deleted'
            : 'billing.webhook.subscription_updated',
          entityType: 'organization',
          entityId: organizationId,
          metadata: { subscriptionId: subscription.id, status: subscriptionStatus },
        });
      }
    }

    return { received: true };
  });
}
