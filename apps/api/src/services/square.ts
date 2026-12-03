import { config } from '../config';
import { addDays, zonedDateTimeToUtc } from '../lib/dates';

export const SQUARE_SCOPES = ['PAYMENTS_READ', 'ORDERS_READ', 'MERCHANT_PROFILE_READ'] as const;
const SQUARE_VERSION = '2024-10-17';

export interface SquareTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_at?: string;
  merchant_id?: string;
  token_type?: string;
}

export interface SquareMoney {
  amount?: number;
  currency?: string;
}

export interface SquarePayment {
  id: string;
  created_at?: string;
  amount_money?: SquareMoney;
  total_money?: SquareMoney;
  processing_fee?: { amount_money?: SquareMoney }[];
  source_type?: string;
  cash_details?: unknown;
}

export interface SquareLocation {
  id: string;
  name?: string;
}

function trimBase(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Square OAuth and API share the same host per environment. */
export function squareApiBase(): string {
  return config.SQUARE_ENVIRONMENT === 'production'
    ? 'https://connect.squareup.com'
    : 'https://connect.squareupsandbox.com';
}

export function squareRedirectUri(): string {
  return `${trimBase(config.APP_URL)}/api/v1/integrations/square/callback`;
}

export function squareWebhookNotificationUrl(): string {
  return `${trimBase(config.APP_URL)}/api/v1/integrations/square/webhook`;
}

export function buildSquareAuthorizeUrl(state: string): string {
  if (!config.SQUARE_CLIENT_ID) {
    throw new Error('SQUARE_CLIENT_ID is not configured');
  }
  const params = new URLSearchParams({
    client_id: config.SQUARE_CLIENT_ID,
    scope: SQUARE_SCOPES.join(' '),
    state,
    session: 'false',
    redirect_uri: squareRedirectUri(),
  });
  return `${squareApiBase()}/oauth2/authorize?${params.toString()}`;
}

async function squareFetch<T>(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }): Promise<T> {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: init.headers,
    body: init.body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Square API ${response.status}: ${detail.slice(0, 300)}`);
  }
  return (await response.json()) as T;
}

export async function exchangeSquareCode(code: string): Promise<SquareTokenResponse> {
  const body: Record<string, string> = {
    client_id: config.SQUARE_CLIENT_ID ?? '',
    client_secret: config.SQUARE_CLIENT_SECRET ?? '',
    code,
    grant_type: 'authorization_code',
    redirect_uri: squareRedirectUri(),
  };
  return squareFetch<SquareTokenResponse>(`${squareApiBase()}/oauth2/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'Square-Version': SQUARE_VERSION,
    },
    body: JSON.stringify(body),
  });
}

function authHeaders(accessToken: string): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    accept: 'application/json',
    'Square-Version': SQUARE_VERSION,
  };
}

export async function listSquareLocations(accessToken: string): Promise<SquareLocation[]> {
  const result = await squareFetch<{ locations?: SquareLocation[] }>(
    `${squareApiBase()}/v2/locations`,
    { headers: authHeaders(accessToken) },
  );
  return result.locations ?? [];
}

/**
 * Fetch every payment in the inclusive [from, to] date window.
 * Dates are `YYYY-MM-DD` and refer to the store's IANA timezone; the window is
 * converted to UTC instants so a late-evening Alberta sale stays on its local
 * business day.
 */
export async function listSquarePayments(
  accessToken: string,
  params: { locationId?: string; from: string; to: string; timezone?: string },
): Promise<SquarePayment[]> {
  const timezone = params.timezone ?? 'America/Edmonton';
  const beginTime = zonedDateTimeToUtc(params.from, '00:00', timezone).toISOString();
  const endTime = zonedDateTimeToUtc(addDays(params.to, 1), '00:00', timezone).toISOString();
  const payments: SquarePayment[] = [];
  let cursor: string | undefined;

  // Hard cap to avoid an unbounded loop if Square keeps returning a cursor.
  for (let page = 0; page < 200; page += 1) {
    const query = new URLSearchParams({
      begin_time: beginTime,
      end_time: endTime,
      sort_order: 'ASC',
      limit: '100',
    });
    if (params.locationId) query.set('location_id', params.locationId);
    if (cursor) query.set('cursor', cursor);

    const result = await squareFetch<{ payments?: SquarePayment[]; cursor?: string }>(
      `${squareApiBase()}/v2/payments?${query.toString()}`,
      { headers: authHeaders(accessToken) },
    );
    payments.push(...(result.payments ?? []));
    cursor = result.cursor;
    if (!cursor) break;
  }
  return payments;
}

export function isCashPayment(payment: SquarePayment): boolean {
  return payment.source_type === 'CASH' || payment.cash_details !== undefined;
}

export function paymentFeesCents(payment: SquarePayment): number {
  if (!payment.processing_fee || payment.processing_fee.length === 0) return 0;
  const total = payment.processing_fee.reduce(
    (sum, fee) => sum + Math.abs(fee.amount_money?.amount ?? 0),
    0,
  );
  return Math.max(0, Math.round(total));
}
