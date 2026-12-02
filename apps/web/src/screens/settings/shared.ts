import type {
  BillingInterval,
  Integration,
  OrgPlan,
  Role,
  SessionResponse,
  Store,
} from '@bossai/shared';
import type { ZodError } from 'zod';
import { ApiError } from '../../lib/api';

export const MONTHLY_PRICE_PER_STORE_CENTS = 7900;

export const ROLE_LABELS: Record<Role, string> = {
  owner: '老板',
  manager: '店长',
  staff: '员工',
};

export const PLAN_LABELS: Record<OrgPlan, string> = {
  trial: '试用版',
  pro: '专业版',
  suspended: '已暂停',
};

export const BILLING_INTERVAL_LABELS: Record<BillingInterval, string> = {
  monthly: '按月',
  annual: '按年',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  active: '生效中',
  trialing: '试用中',
  past_due: '逾期未付',
  canceled: '已取消',
  unpaid: '未支付',
  paused: '已暂停',
  incomplete: '未完成',
  incomplete_expired: '已失效',
};

// Payroll/tax and the date helpers currently implement Alberta rules only.
export const TIMEZONE_OPTIONS = [
  { value: 'America/Edmonton', label: 'America/Edmonton · 山地时间（阿尔伯塔）' },
] as const;

export const SQUARE_CONFIG_ENV = ['SQUARE_CLIENT_ID', 'SQUARE_CLIENT_SECRET'] as const;
export const SQUARE_ENCRYPTION_ENV = 'ENCRYPTION_KEY';
export const STRIPE_CONFIG_ENV = [
  'STRIPE_SECRET_KEY',
  'STRIPE_PRICE_ID_MONTHLY',
  'STRIPE_PRICE_ID_ANNUAL',
  'STRIPE_WEBHOOK_SECRET',
] as const;

export const SQUARE_OAUTH_ERRORS: Record<string, string> = {
  access_denied: '已取消 Square 授权',
  state_expired: 'Square 授权已过期，请重试',
  invalid_state: 'Square 授权校验失败，请重试',
  missing_code: '未收到 Square 授权码，请重试',
  exchange_failed: '与 Square 交换访问令牌失败，请重试',
};

export interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  storeId: string | null;
  joinedAt: string;
}

export interface MembersResponse {
  members: Member[];
}

export interface InviteResponse {
  email: string;
  expiresInDays: number;
  added?: boolean;
  emailDelivered: boolean;
  ok: true;
}

export interface StoresResponse {
  stores: Store[];
}

export interface IntegrationsResponse {
  integrations: Integration[];
}

export interface SyncResponse {
  imported: number;
}

export interface RedirectResponse {
  url: string;
}

export interface SessionResponseEnvelope {
  session: SessionResponse;
}

export function isOwner(role: Role): boolean {
  return role === 'owner';
}

export function isManagerOrOwner(role: Role): boolean {
  return role === 'owner' || role === 'manager';
}

export function isNotConfigured(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.code === 'NOT_CONFIGURED';
}

export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

export function zodFieldErrors(error: ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!result[key]) result[key] = issue.message;
  }
  return result;
}

export function trialDaysLeft(iso: string | null): number | null {
  if (!iso) return null;
  const endsAt = new Date(iso).getTime();
  if (Number.isNaN(endsAt)) return null;
  return Math.ceil((endsAt - Date.now()) / 86_400_000);
}

export function timezoneLabel(timezone: string): string {
  const match = TIMEZONE_OPTIONS.find((option) => option.value === timezone);
  return match ? match.label : timezone;
}

export function squareConnectUrl(storeId: string, organizationId: string): string {
  return `/api/v1/integrations/square/connect?storeId=${encodeURIComponent(storeId)}&orgId=${encodeURIComponent(organizationId)}`;
}

export function storeAddressText(store: Store): string {
  const address = store.address;
  if (!address) return store.city || '未填写地址';
  const parts = [address.line1, address.city, address.province, address.postalCode].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  return parts.length > 0 ? parts.join(' · ') : '未填写地址';
}

export function integrationStatusLabel(status: Integration['status']): string {
  if (status === 'connected') return '已连接';
  if (status === 'error') return '同步异常';
  return '未连接';
}

export function integrationStatusTone(status: Integration['status']): 'success' | 'danger' | 'default' {
  if (status === 'connected') return 'success';
  if (status === 'error') return 'danger';
  return 'default';
}
