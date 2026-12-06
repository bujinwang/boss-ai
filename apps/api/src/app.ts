import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { registerAuthRoutes } from './auth/routes';
import { authHook } from './auth/hooks';
import { registerOrgRoutes } from './modules/orgs';
import { registerStaffRoutes } from './modules/staff';
import { registerScheduleRoutes } from './modules/schedule';
import { registerTimeclockRoutes } from './modules/timeclock';
import { registerInventoryRoutes } from './modules/inventory';
import { registerSupplierRoutes } from './modules/suppliers';
import { registerProcurementRoutes } from './modules/procurement';
import { registerSalesRoutes } from './modules/sales';
import { registerReconciliationRoutes } from './modules/reconciliation';
import { registerExpenseRoutes } from './modules/expenses';
import { registerInsightRoutes } from './modules/insights';
import { registerTaskRoutes } from './modules/tasks';
import { registerChatRoutes } from './modules/chat';
import { registerPayrollRoutes } from './modules/payroll';
import { registerIntegrationRoutes } from './modules/integrations';
import { registerBillingRoutes } from './modules/billing';
import { registerFileRoutes } from './modules/files';
import { registerAssistantRoutes } from './modules/assistant';
import { registerPrivacyRoutes } from './modules/privacy';
import { config } from './config';
import { pool } from './db/client';
import { AppError } from './lib/errors';
import { logger } from './lib/logger';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: logger,
    trustProxy: config.trustProxy,
    bodyLimit: 2 * 1024 * 1024,
    requestIdHeader: 'x-request-id',
    genReqId: () => randomUUID(),
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    keyGenerator: (request) => request.ip,
  });
  await app.register(multipart, {
    limits: {
      fileSize: config.MAX_UPLOAD_MB * 1024 * 1024,
      files: 5,
    },
  });

  // Preserve raw JSON for provider webhook signature verification.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body, done) => {
      const raw = typeof body === 'string' ? body : body.toString('utf8');
      request.rawBody = raw;
      if (raw.trim() === '') {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(raw));
      } catch (error) {
        done(error as Error);
      }
    },
  );
  app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_request, body, done) => {
    done(null, body);
  });

  // Must be registered before encapsulated route plugins so they inherit it.
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: request.id,
        },
      });
    }
    if ((error as { code?: string }).code === '23505') {
      return reply.code(409).send({
        error: {
          code: 'CONFLICT',
          message: '数据已存在，请检查后重试',
          requestId: request.id,
        },
      });
    }
    if ((error as { statusCode?: number }).statusCode === 429) {
      return reply.code(429).send({
        error: {
          code: 'RATE_LIMITED',
          message: '请求过于频繁，请稍后再试',
          requestId: request.id,
        },
      });
    }
    if ((error as { validation?: unknown }).validation) {
      return reply.code(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: '请求参数有误',
          details: (error as { validation?: unknown }).validation,
          requestId: request.id,
        },
      });
    }

    request.log.error({ err: error }, 'unhandled request error');
    return reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: config.isProduction
          ? '服务器开小差了，请稍后再试'
          : error instanceof Error
            ? error.message
            : 'Unknown error',
        requestId: request.id,
      },
    });
  });

  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/api/')) {
      await authHook(request, reply);
    }
  });

  app.get('/api/health', async () => ({ ok: true, version: '2.0.0' }));
  app.get('/api/ready', async (_request, reply) => {
    try {
      await pool.query('select 1');
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  await app.register(registerAuthRoutes, { prefix: '/api/v1' });
  await app.register(registerOrgRoutes, { prefix: '/api/v1' });
  await app.register(registerStaffRoutes, { prefix: '/api/v1' });
  await app.register(registerScheduleRoutes, { prefix: '/api/v1' });
  await app.register(registerTimeclockRoutes, { prefix: '/api/v1' });
  await app.register(registerInventoryRoutes, { prefix: '/api/v1' });
  await app.register(registerSupplierRoutes, { prefix: '/api/v1' });
  await app.register(registerProcurementRoutes, { prefix: '/api/v1' });
  await app.register(registerSalesRoutes, { prefix: '/api/v1' });
  await app.register(registerReconciliationRoutes, { prefix: '/api/v1' });
  await app.register(registerExpenseRoutes, { prefix: '/api/v1' });
  await app.register(registerInsightRoutes, { prefix: '/api/v1' });
  await app.register(registerTaskRoutes, { prefix: '/api/v1' });
  await app.register(registerChatRoutes, { prefix: '/api/v1' });
  await app.register(registerPayrollRoutes, { prefix: '/api/v1' });
  await app.register(registerIntegrationRoutes, { prefix: '/api/v1' });
  await app.register(registerBillingRoutes, { prefix: '/api/v1' });
  await app.register(registerFileRoutes, { prefix: '/api/v1' });
  await app.register(registerAssistantRoutes, { prefix: '/api/v1' });
  await app.register(registerPrivacyRoutes, { prefix: '/api/v1' });

  const webDist = path.join(config.repoRoot, 'apps/web/dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: false,
      index: false,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: '接口不存在', requestId: request.id },
      });
    }
    if (existsSync(path.join(webDist, 'index.html'))) {
      return reply.type('text/html').sendFile('index.html', webDist);
    }
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '页面不存在' } });
  });

  app.addHook('onClose', async () => {
    await pool.end();
  });

  return app as unknown as FastifyInstance;
}
