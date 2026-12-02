import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

for (const file of ['.env', '.env.local']) {
  const candidate = path.join(repoRoot, file);
  if (existsSync(candidate)) dotenv.config({ path: candidate, override: file === '.env.local' });
}

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://localhost:5432/bossai_dev'),
  DATABASE_SSL: booleanFromString.optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters')
    .default('dev-only-session-secret-change-me-please-32'),
  ENCRYPTION_KEY: z.string().default(''),
  COOKIE_SECURE: booleanFromString.optional(),
  // false | true | hop count | CIDR list, passed through to Fastify.
  TRUST_PROXY: z.string().optional(),

  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  AI_DAILY_MESSAGE_LIMIT: z.coerce.number().int().min(0).default(200),

  SQUARE_CLIENT_ID: z.string().optional(),
  SQUARE_CLIENT_SECRET: z.string().optional(),
  SQUARE_ENVIRONMENT: z.enum(['sandbox', 'production']).default('sandbox'),
  SQUARE_WEBHOOK_SIGNATURE_KEY: z.string().optional(),

  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_ID_MONTHLY: z.string().optional(),
  STRIPE_PRICE_ID_ANNUAL: z.string().optional(),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('掌柜 AI <notifications@example.com>'),

  UPLOAD_DIR: z.string().default('var/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(50).default(15),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

function decodeKey(value: string): Buffer | null {
  if (!value) return null;
  try {
    const buf = Buffer.from(value, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

const encryptionKey = decodeKey(env.ENCRYPTION_KEY);
if (env.NODE_ENV === 'production' && !encryptionKey) {
  // eslint-disable-next-line no-console
  console.error(
    'ENCRYPTION_KEY must be a base64-encoded 32-byte key in production (openssl rand -base64 32).',
  );
  process.exit(1);
}

if (
  env.NODE_ENV === 'production' &&
  env.SESSION_SECRET === 'dev-only-session-secret-change-me-please-32'
) {
  // eslint-disable-next-line no-console
  console.error('SESSION_SECRET must be changed in production.');
  process.exit(1);
}

if (env.NODE_ENV === 'production' && !env.APP_URL.startsWith('https://')) {
  // eslint-disable-next-line no-console
  console.error('APP_URL must be an https:// origin in production (secure cookies, CSRF).');
  process.exit(1);
}

export const config = {
  ...env,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  databaseSsl: env.DATABASE_SSL ?? false,
  trustProxy: (() => {
    const raw = env.TRUST_PROXY?.trim();
    if (!raw || raw === 'false' || raw === '0') return false;
    if (raw === 'true') return true;
    // Fastify accepts hop counts as strings ("1") or CIDR lists.
    if (/^\d+$/.test(raw)) return raw;
    return raw;
  })(),
  cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  encryptionKey,
  uploadDir: path.isAbsolute(env.UPLOAD_DIR)
    ? env.UPLOAD_DIR
    : path.join(repoRoot, env.UPLOAD_DIR),
  repoRoot,
  anthropicEnabled: Boolean(env.ANTHROPIC_API_KEY),
  stripeEnabled: Boolean(env.STRIPE_SECRET_KEY),
  squareEnabled: Boolean(env.SQUARE_CLIENT_ID && env.SQUARE_CLIENT_SECRET),
  emailEnabled: Boolean(env.RESEND_API_KEY),
};

export type AppConfig = typeof config;
