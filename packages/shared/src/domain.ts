import { z } from 'zod';

export const ROLES = ['owner', 'manager', 'staff'] as const;
export type Role = (typeof ROLES)[number];

export const ORG_PLANS = ['trial', 'pro', 'suspended'] as const;
export type OrgPlan = (typeof ORG_PLANS)[number];

export const SHIFT_STATUSES = [
  'draft',
  'published',
  'swap_pending',
  'completed',
  'cancelled',
] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const SWAP_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type SwapStatus = (typeof SWAP_STATUSES)[number];

export const SKU_CATEGORIES = ['ingredient', 'packaging', 'supply'] as const;
export type SkuCategory = (typeof SKU_CATEGORIES)[number];

export const PO_STATUSES = ['draft', 'sent', 'partially_received', 'received', 'cancelled'] as const;
export type PurchaseOrderStatus = (typeof PO_STATUSES)[number];

export const BILLING_INTERVALS = ['monthly', 'annual'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const SALES_CHANNELS = [
  'pos_card',
  'pos_cash',
  'ubereats',
  'skipthedishes',
  'doordash',
  'other',
] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export const CHANNEL_LABELS: Record<SalesChannel, string> = {
  pos_card: 'POS 刷卡',
  pos_cash: '现金',
  ubereats: 'Uber Eats',
  skipthedishes: 'Skip',
  doordash: 'DoorDash',
  other: '其他',
};

export const EXPENSE_CATEGORIES = [
  'food',
  'packaging',
  'labor',
  'rent',
  'marketing',
  'utilities',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const TASK_KINDS = ['prep', 'cleaning', 'count', 'expiry', 'other'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const INTEGRATION_PROVIDERS = ['square', 'stripe', 'resend', 'anthropic'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: '周一',
  tue: '周二',
  wed: '周三',
  thu: '周四',
  fri: '周五',
  sat: '周六',
  sun: '周日',
};

export type MoneyCents = number;

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export const IdSchema = z.uuid();
export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, '日期不存在');
export const TimeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:MM');
// The payroll/tax engine and date helpers currently implement Alberta rules.
export const TimezoneSchema = z.literal('America/Edmonton').default('America/Edmonton');

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254)
  .email('请输入有效邮箱');

export const PasswordSchema = z
  .string()
  .min(12, '密码至少 12 位')
  .max(128, '密码最多 128 位')
  .regex(/[a-zA-Z]/, '密码需包含字母')
  .regex(/\d/, '密码需包含数字');

export const DisplayNameSchema = z.string().trim().min(1, '请输入姓名').max(80);

export const RegisterSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  name: DisplayNameSchema,
  organizationName: z.string().trim().min(1).max(120).optional(),
  storeName: z.string().trim().min(1).max(120).optional(),
  timezone: TimezoneSchema.optional(),
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(128),
});

export const ForgotPasswordSchema = z.object({ email: EmailSchema });

export const ResetPasswordSchema = z.object({
  token: z.string().min(20).max(256),
  password: PasswordSchema,
});

export const VerifyEmailSchema = z.object({ token: z.string().min(20).max(256) });

export const InviteSchema = z.object({
  email: EmailSchema,
  role: z.enum(['manager', 'staff']),
  storeId: IdSchema.optional(),
  staffName: DisplayNameSchema.optional(),
});

export const AcceptInviteSchema = z.object({
  token: z.string().min(20).max(256),
  name: DisplayNameSchema,
  password: PasswordSchema,
});

export const UpdateProfileSchema = z.object({
  name: DisplayNameSchema.optional(),
  currentPassword: z.string().max(128).optional(),
  newPassword: PasswordSchema.optional(),
});

export function isManagerOrOwner(role: Role): boolean {
  return role === 'owner' || role === 'manager';
}

export function canManageStore(role: Role): boolean {
  return role === 'owner' || role === 'manager';
}

export function canManageBilling(role: Role): boolean {
  return role === 'owner';
}

export function canApproveSwap(role: Role): boolean {
  return role === 'owner' || role === 'manager';
}
