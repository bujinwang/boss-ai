import type { ZodType } from 'zod';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  unauthorized: (message = '请先登录') => new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = '没有权限执行此操作') => new AppError(403, 'FORBIDDEN', message),
  notFound: (message = '资源不存在') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details),
  badRequest: (message: string, details?: unknown) =>
    new AppError(400, 'BAD_REQUEST', message, details),
  validation: (details: unknown, message = '请求参数有误') =>
    new AppError(422, 'VALIDATION_ERROR', message, details),
  rateLimited: (message = '操作过于频繁，请稍后再试') =>
    new AppError(429, 'RATE_LIMITED', message),
  notConfigured: (feature: string) =>
    new AppError(503, 'NOT_CONFIGURED', `${feature} 尚未配置，请联系管理员`),
  paymentRequired: (message = '订阅已过期，请先续费') =>
    new AppError(402, 'PAYMENT_REQUIRED', message),
};

export function parseInput<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw Errors.validation(
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}
