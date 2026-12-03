import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { IsoDateSchema } from '@bossai/shared';
import { assertStoreAccess, requireAuth, requireRole } from '../auth/context';
import { config } from '../config';
import { db } from '../db/client';
import { dailySales, integrations } from '../db/schema';
import { decryptSecret, encryptSecret, timingSafeStringEqual } from '../lib/crypto';
import { dateInZone } from '../lib/dates';
import { Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';
import {
  buildSquareAuthorizeUrl,
  exchangeSquareCode,
  isCashPayment,
  listSquareLocations,
  listSquarePayments,
  paymentFeesCents,
  squareWebhookNotificationUrl,
} from '../services/square';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const ConnectQuerySchema = z.object({
  storeId: z.uuid(),
  orgId: z.uuid().optional(),
});

const CallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().max(100).optional(),
  error_description: z.string().max(300).optional(),
});

const SquareStateSchema = z.object({
  orgId: z.uuid(),
  userId: z.uuid(),
  storeId: z.uuid(),
  exp: z.number().int(),
});

const SyncSchema = z
  .object({
    storeId: z.uuid(),
    from: IsoDateSchema,
    to: IsoDateSchema,
  })
  .refine((value) => value.from <= value.to, { message: '开始日期不能晚于结束日期' });

function redirectToIntegrations(reply: FastifyReply, query: string) {
  return reply.redirect(
    `${config.APP_URL.replace(/\/+$/, '')}/settings?tab=integrations&${query}`,
  );
}

function headerValue(value: string | string[] | undefined): string | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

type IntegrationStatus = 'connected' | 'disconnected' | 'error';

function normalizeStatus(status: string): IntegrationStatus {
  if (status === 'connected' || status === 'error') return status;
  return 'disconnected';
}

function integrationMetadata(raw: Record<string, unknown> | null): Record<string, unknown> | null {
  return raw ?? null;
}

export async function registerIntegrationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/integrations', async (request) => {
    const auth = requireAuth(request);
    const accessibleStores = new Set(auth.activeOrg.stores.map((store) => store.id));
    const rows = await db
      .select({
        id: integrations.id,
        provider: integrations.provider,
        storeId: integrations.storeId,
        status: integrations.status,
        metadata: integrations.metadata,
        lastSyncAt: integrations.lastSyncAt,
        lastError: integrations.lastError,
        createdAt: integrations.createdAt,
      })
      .from(integrations)
      .where(eq(integrations.organizationId, auth.activeOrg.organizationId));

    return {
      integrations: rows
        .filter((row) => row.storeId === null || accessibleStores.has(row.storeId))
        .map((row) => {
          const metadata = integrationMetadata(row.metadata);
          const connectedAt =
            typeof metadata?.connectedAt === 'string'
              ? metadata.connectedAt
              : row.status === 'connected'
                ? row.createdAt.toISOString()
                : null;
          return {
            id: row.id,
            provider: row.provider,
            storeId: row.storeId,
            status: normalizeStatus(row.status),
            connectedAt,
            lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
            lastError: row.lastError,
            metadata,
          };
        }),
    };
  });

  app.get('/integrations/square/connect', async (request, reply) => {
    const auth = requireAuth(request);
    const { storeId, orgId } = parseInput(ConnectQuerySchema, request.query);
    const membership = orgId
      ? auth.memberships.find((m) => m.organizationId === orgId)
      : auth.activeOrg;
    if (!membership) throw Errors.forbidden('没有该组织的访问权限');
    if (membership.role !== 'owner' && membership.role !== 'manager') {
      throw Errors.forbidden('只有老板或店长可以连接 Square');
    }
    if (!membership.stores.some((store) => store.id === storeId)) {
      throw Errors.forbidden('没有该门店的访问权限');
    }

    // This route is a full-page navigation, so configuration errors must return
    // to Settings instead of rendering a raw JSON 503 page.
    if (!config.squareEnabled) {
      return redirectToIntegrations(reply, 'square=error&reason=not_configured');
    }
    if (!config.encryptionKey) {
      return redirectToIntegrations(reply, 'square=error&reason=missing_encryption_key');
    }

    const state = encryptSecret(
      JSON.stringify({
        orgId: membership.organizationId,
        userId: auth.user.id,
        storeId,
        exp: Date.now() + OAUTH_STATE_TTL_MS,
      }),
    );

    await recordAudit({
      organizationId: membership.organizationId,
      actorUserId: auth.user.id,
      action: 'integration.square.connect',
      entityType: 'integration',
      entityId: storeId,
      metadata: { provider: 'square', storeId },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.redirect(buildSquareAuthorizeUrl(state));
  });

  app.get('/integrations/square/callback', async (request, reply) => {
    if (!config.squareEnabled) throw Errors.notConfigured('Square 集成');

    const query = parseInput(CallbackQuerySchema, request.query);
    if (query.error) {
      return redirectToIntegrations(reply, `square=error&reason=${encodeURIComponent(query.error)}`);
    }
    if (!query.code || !query.state) {
      return redirectToIntegrations(reply, 'square=error&reason=missing_code');
    }

    let state: z.infer<typeof SquareStateSchema>;
    try {
      const parsed: unknown = JSON.parse(decryptSecret(query.state));
      state = SquareStateSchema.parse(parsed);
      if (state.exp < Date.now()) {
        return redirectToIntegrations(reply, 'square=error&reason=state_expired');
      }
    } catch {
      return redirectToIntegrations(reply, 'square=error&reason=invalid_state');
    }

    try {
      const token = await exchangeSquareCode(query.code);
      const now = new Date();
      const expiresAt = token.expires_at ? new Date(token.expires_at) : null;

      const [existing] = await db
        .select({ metadata: integrations.metadata })
        .from(integrations)
        .where(
          and(
            eq(integrations.organizationId, state.orgId),
            eq(integrations.provider, 'square'),
            eq(integrations.storeId, state.storeId),
          ),
        )
        .limit(1);

      const metadata: Record<string, unknown> = {
        ...(existing?.metadata ?? {}),
        connectedAt: now.toISOString(),
        scopes: ['PAYMENTS_READ', 'ORDERS_READ', 'MERCHANT_PROFILE_READ'],
      };
      if (token.merchant_id) metadata.merchantId = token.merchant_id;

      await db
        .insert(integrations)
        .values({
          organizationId: state.orgId,
          storeId: state.storeId,
          provider: 'square',
          status: 'connected',
          accessTokenEncrypted: encryptSecret(token.access_token),
          refreshTokenEncrypted: token.refresh_token ? encryptSecret(token.refresh_token) : null,
          expiresAt,
          metadata,
          lastError: null,
        })
        .onConflictDoUpdate({
          target: [integrations.organizationId, integrations.provider, integrations.storeId],
          set: {
            status: 'connected',
            accessTokenEncrypted: encryptSecret(token.access_token),
            refreshTokenEncrypted: token.refresh_token ? encryptSecret(token.refresh_token) : null,
            expiresAt,
            metadata,
            lastError: null,
            updatedAt: now,
          },
        });

      await recordAudit({
        organizationId: state.orgId,
        actorUserId: state.userId,
        action: 'integration.square.connected',
        entityType: 'integration',
        entityId: state.storeId,
        metadata: { provider: 'square', storeId: state.storeId },
        ip: request.ip,
        requestId: request.id,
      });

      return redirectToIntegrations(reply, 'square=connected');
    } catch (error) {
      request.log.error({ err: error }, 'square oauth exchange failed');
      return redirectToIntegrations(reply, 'square=error&reason=exchange_failed');
    }
  });

  app.post('/integrations/square/sync', async (request) => {
    const auth = requireRole(request, ['owner', 'manager']);
    const input = parseInput(SyncSchema, request.body);
    const store = assertStoreAccess(auth, input.storeId);

    if (!config.squareEnabled) throw Errors.notConfigured('Square 集成');

    const [integration] = await db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.organizationId, auth.activeOrg.organizationId),
          eq(integrations.provider, 'square'),
          eq(integrations.storeId, input.storeId),
        ),
      )
      .limit(1);

    if (!integration || !integration.accessTokenEncrypted) {
      throw Errors.notConfigured('Square 集成（请先连接门店）');
    }

    let accessToken: string;
    try {
      accessToken = decryptSecret(integration.accessTokenEncrypted);
    } catch {
      throw Errors.notConfigured('Square 集成凭证（请重新连接）');
    }

    try {
      const locations = await listSquareLocations(accessToken);
      const metadata: Record<string, unknown> = { ...(integration.metadata ?? {}) };
      const locationId =
        typeof metadata.locationId === 'string'
          ? metadata.locationId
          : locations[0]?.id;
      if (locationId) metadata.locationId = locationId;

      const payments = await listSquarePayments(accessToken, {
        locationId,
        from: input.from,
        to: input.to,
        timezone: store.timezone,
      });

      const rows = payments.map((payment) => {
        const grossCents = Math.max(0, Math.round(payment.amount_money?.amount ?? 0));
        const feesCents = paymentFeesCents(payment);
        const createdAt = payment.created_at ? new Date(payment.created_at) : new Date();
        const date = Number.isNaN(createdAt.getTime())
          ? input.from
          : dateInZone(createdAt, store.timezone);
        return {
          organizationId: auth.activeOrg.organizationId,
          storeId: input.storeId,
          date,
          channel: isCashPayment(payment) ? ('pos_cash' as const) : ('pos_card' as const),
          grossCents,
          feesCents,
          netCents: grossCents - feesCents,
          source: 'square',
          externalId: payment.id,
          note: null,
          importedAt: new Date(),
          createdBy: auth.user.id,
        };
      });

      if (rows.length > 0) {
        await db.transaction(async (tx) => {
          for (const row of rows) {
            await tx
              .insert(dailySales)
              .values(row)
              .onConflictDoUpdate({
                target: [dailySales.storeId, dailySales.source, dailySales.externalId],
                set: {
                  date: row.date,
                  channel: row.channel,
                  grossCents: row.grossCents,
                  feesCents: row.feesCents,
                  netCents: row.netCents,
                  note: row.note,
                  importedAt: row.importedAt,
                  createdBy: row.createdBy,
                },
              });
          }
        });
      }

      await db
        .update(integrations)
        .set({
          status: 'connected',
          metadata,
          lastSyncAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(integrations.id, integration.id),
            eq(integrations.organizationId, auth.activeOrg.organizationId),
          ),
        );

      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'integration.square.sync',
        entityType: 'integration',
        entityId: integration.id,
        metadata: {
          storeId: input.storeId,
          from: input.from,
          to: input.to,
          imported: rows.length,
        },
        ip: request.ip,
        requestId: request.id,
      });

      return { imported: rows.length };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Square error';
      await db
        .update(integrations)
        .set({ status: 'error', lastError: message.slice(0, 500), updatedAt: new Date() })
        .where(
          and(
            eq(integrations.id, integration.id),
            eq(integrations.organizationId, auth.activeOrg.organizationId),
          ),
        );
      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'integration.square.sync_failed',
        entityType: 'integration',
        entityId: integration.id,
        metadata: { storeId: input.storeId, reason: message.slice(0, 200) },
        ip: request.ip,
        requestId: request.id,
      });
      throw error;
    }
  });

  app.post('/integrations/square/webhook', async (request, reply) => {
    if (!config.SQUARE_WEBHOOK_SIGNATURE_KEY) {
      throw Errors.notConfigured('Square Webhook');
    }

    const signature = headerValue(request.headers['x-square-hmacsha256-signature']);
    const rawBody = request.rawBody;
    if (!signature || !rawBody) {
      return reply
        .code(401)
        .send({ error: { code: 'UNAUTHORIZED', message: '签名无效', requestId: request.id } });
    }

    const expected = createHmac('sha256', config.SQUARE_WEBHOOK_SIGNATURE_KEY)
      .update(`${squareWebhookNotificationUrl()}${rawBody}`)
      .digest('base64');

    if (!timingSafeStringEqual(expected, signature)) {
      return reply
        .code(401)
        .send({ error: { code: 'UNAUTHORIZED', message: '签名无效', requestId: request.id } });
    }

    return { ok: true };
  });
}
