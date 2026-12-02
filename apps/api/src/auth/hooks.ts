import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config';
import { Errors } from '../lib/errors';
import { loadMembershipContexts } from './context';
import { SESSION_COOKIE, clearSessionCookie, findSession } from './session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WEBHOOK_PATHS = new Set([
  '/api/v1/integrations/stripe/webhook',
  '/api/v1/integrations/square/webhook',
]);

function headerValue(value: string | string[] | undefined): string | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function allowedOrigins(): Set<string> {
  const origins = new Set<string>();
  try {
    origins.add(new URL(config.APP_URL).origin);
  } catch {
    /* validated by config */
  }
  if (!config.isProduction) {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
    origins.add('http://localhost:3000');
  }
  return origins;
}

export async function authHook(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  request.auth = null;
  request.sessionToken = null;

  const origin = headerValue(request.headers.origin);
  if (origin && !allowedOrigins().has(origin)) {
    throw Errors.forbidden('请求来源不被允许');
  }

  if (!SAFE_METHODS.has(request.method) && !WEBHOOK_PATHS.has(request.url.split('?')[0] ?? '')) {
    const requestedWith = headerValue(request.headers['x-requested-with']);
    if (requestedWith !== 'XMLHttpRequest') {
      throw Errors.forbidden('缺少 CSRF 防护头');
    }
  }

  const token = request.cookies[SESSION_COOKIE];
  if (!token) return;

  const found = await findSession(token);
  if (!found) {
    clearSessionCookie(reply);
    return;
  }

  const membershipList = await loadMembershipContexts(found.user.id);
  if (membershipList.length === 0) return;

  const requestedOrgId = headerValue(request.headers['x-org-id']);
  const activeOrg = requestedOrgId
    ? membershipList.find((m) => m.organizationId === requestedOrgId)
    : membershipList[0];
  if (!activeOrg) throw Errors.forbidden('没有该组织的访问权限');

  const requestedStoreId = headerValue(request.headers['x-store-id']);
  if (requestedStoreId && !activeOrg.stores.some((s) => s.id === requestedStoreId)) {
    throw Errors.forbidden('没有该门店的访问权限');
  }

  request.auth = {
    sessionId: found.sessionId,
    user: found.user,
    memberships: membershipList,
    activeOrg,
    activeStoreId: requestedStoreId ?? activeOrg.stores[0]?.id ?? null,
  };
  request.sessionToken = token;

  // Suspended subscriptions are read-only: billing/auth must remain reachable.
  const path = request.url.split('?')[0] ?? '';
  if (
    activeOrg.plan === 'suspended' &&
    !SAFE_METHODS.has(request.method) &&
    !path.startsWith('/api/v1/billing') &&
    !path.startsWith('/api/v1/auth') &&
    !path.startsWith('/api/v1/integrations/stripe') &&
    !path.startsWith('/api/v1/integrations/square/webhook')
  ) {
    throw Errors.paymentRequired('订阅已暂停，请先在设置中续费');
  }
}
