import Stripe from 'stripe';
import type { BillingInterval, OrgPlan } from '@bossai/shared';
import { config } from '../config';
import { Errors } from '../lib/errors';

const STRIPE_API_VERSION = '2025-08-27.basil';

export function stripePriceIdFor(interval: BillingInterval): string | null {
  const priceId =
    interval === 'annual' ? config.STRIPE_PRICE_ID_ANNUAL : config.STRIPE_PRICE_ID_MONTHLY;
  return priceId || null;
}

export function isStripeBillingConfigured(interval?: BillingInterval): boolean {
  if (!config.STRIPE_SECRET_KEY) return false;
  if (interval) return Boolean(stripePriceIdFor(interval));
  return Boolean(config.STRIPE_PRICE_ID_MONTHLY || config.STRIPE_PRICE_ID_ANNUAL);
}

export function createStripeClient(): Stripe {
  if (!config.STRIPE_SECRET_KEY) throw Errors.notConfigured('Stripe 账单');
  return new Stripe(config.STRIPE_SECRET_KEY, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
  });
}

/**
 * Verify a Stripe webhook signature. Throws a Chinese AppError (400) on bad
 * signatures and a 503 when the provider is not configured.
 */
export function constructStripeEvent(rawBody: string, signature: string): Stripe.Event {
  if (!config.STRIPE_SECRET_KEY || !config.STRIPE_WEBHOOK_SECRET) {
    throw Errors.notConfigured('Stripe Webhook');
  }
  const stripe = createStripeClient();
  try {
    return stripe.webhooks.constructEvent(rawBody, signature, config.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw Errors.badRequest('Webhook 签名验证失败');
  }
}

/** Map a Stripe subscription status to an organization plan. */
export function planForSubscriptionStatus(status: string): OrgPlan | null {
  switch (status) {
    case 'active':
      return 'pro';
    case 'trialing':
      return 'trial';
    case 'canceled':
    case 'unpaid':
    case 'past_due':
    case 'incomplete':
    case 'incomplete_expired':
    case 'paused':
      return 'suspended';
    default:
      return null;
  }
}

export function objectId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}
