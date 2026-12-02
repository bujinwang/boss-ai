import { useAppStore } from '../store/appStore';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

const BASE = '/api/v1';

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const state = useAppStore.getState();
  const headers = new Headers(options.headers);
  headers.set('x-requested-with', 'XMLHttpRequest');
  // Session bootstrap must not depend on persisted tenant selections; a stale
  // org/store header would turn a valid session into a 403.
  if (!path.startsWith('/auth/')) {
    if (state.activeOrgId) headers.set('x-org-id', state.activeOrgId);
    if (state.activeStoreId) headers.set('x-store-id', state.activeStoreId);
  }

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body,
    signal: options.signal,
  });

  if (response.status === 401) {
    window.dispatchEvent(new Event('bossai:unauthorized'));
    const error = await safeError(response);
    throw error;
  }

  if (!response.ok) {
    throw await safeError(response);
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return (await response.text()) as T;
  return (await response.json()) as T;
}

async function safeError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string; details?: unknown };
      message?: string;
      code?: string;
    };
    return new ApiError(
      response.status,
      body.error?.code ?? body.code ?? 'ERROR',
      body.error?.message ?? body.message ?? '请求失败，请稍后再试',
      body.error?.details,
    );
  } catch {
    return new ApiError(response.status, 'ERROR', '请求失败，请稍后再试');
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '发生未知错误';
}
