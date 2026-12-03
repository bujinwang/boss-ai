import { z } from 'zod';
import {
  BILLING_INTERVALS,
  EXPENSE_CATEGORIES,
  IdSchema,
  IsoDateSchema,
  ORG_PLANS,
  ROLES,
  SALES_CHANNELS,
  SHIFT_STATUSES,
  SKU_CATEGORIES,
  SWAP_STATUSES,
  TASK_KINDS,
  TimeOfDaySchema,
  TimezoneSchema,
  WEEKDAYS,
} from './domain';
import { NonNegativeMoneySchema } from './money';

/* ------------------------------- common ------------------------------- */

export const PaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

export const DateRangeSchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
  })
  .refine((v) => v.from <= v.to, { message: '开始日期不能晚于结束日期' });

export const AddressSchema = z.object({
  line1: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(120),
  province: z.string().trim().min(2).max(2).default('AB'),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().length(2).default('CA'),
});

/* -------------------------------- auth -------------------------------- */

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  emailVerified: z.boolean(),
  createdAt: z.string(),
});

export const StoreSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  city: z.string(),
  timezone: z.string(),
});

export type StoreSummary = z.infer<typeof StoreSummarySchema>;
export type User = z.infer<typeof UserSchema>;
export type Membership = z.infer<typeof MembershipSchema>;
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
export type Store = z.infer<typeof StoreSchema>;
export type Staff = z.infer<typeof StaffSchema>;
export type Shift = z.infer<typeof ShiftSchema>;
export type SwapRequest = z.infer<typeof SwapRequestResponseSchema>;
export type ScheduleRule = z.infer<typeof ScheduleRuleSchema>;
export type Sku = z.infer<typeof SkuSchema>;
export type Supplier = z.infer<typeof SupplierSchema>;
export type PurchaseOrder = z.infer<typeof PurchaseOrderSchema>;
export type Payable = z.infer<typeof PayableSchema>;
export type DailySales = z.infer<typeof DailySalesSchema>;
export type Reconciliation = z.infer<typeof ReconciliationSchema>;
export type Expense = z.infer<typeof ExpenseSchema>;
export type Dashboard = z.infer<typeof DashboardSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type PayrollRun = z.infer<typeof PayrollRunSchema>;
export type BillingStatus = z.infer<typeof BillingStatusSchema>;
export type Integration = z.infer<typeof IntegrationSchema>;
export type UploadedFile = z.infer<typeof UploadedFileSchema>;
export type AiProposal = z.infer<typeof AiProposalSchema>;
export type AssistantMessage = z.infer<typeof AssistantMessageSchema>;

export const MembershipSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  role: z.enum(ROLES),
  plan: z.enum(ORG_PLANS),
  storeId: z.string().nullable(),
  stores: z.array(StoreSummarySchema),
});

export const SessionResponseSchema = z.object({
  user: UserSchema,
  memberships: z.array(MembershipSchema),
  activeOrganizationId: z.string().nullable(),
  activeStoreId: z.string().nullable(),
});

export const SessionEnvelopeSchema = z.object({
  session: SessionResponseSchema.nullable(),
});

export const OkSchema = z.object({ ok: z.literal(true) });

export const InviteResponseSchema = z.object({
  email: z.string(),
  expiresInDays: z.number(),
  emailDelivered: z.boolean(),
  ok: z.literal(true),
  added: z.boolean().optional(),
});

export const CreateOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  storeName: z.string().trim().min(1).max(120),
  storeCity: z.string().trim().min(1).max(120).default('Edmonton'),
  timezone: TimezoneSchema,
});

/* -------------------------------- stores ------------------------------- */

export const StoreSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  shortName: z.string(),
  city: z.string(),
  address: AddressSchema.partial().nullable(),
  timezone: z.string(),
  currency: z.literal('CAD'),
  createdAt: z.string(),
});

export const CreateStoreSchema = z.object({
  name: z.string().trim().min(1).max(120),
  shortName: z.string().trim().min(1).max(40),
  address: AddressSchema.optional(),
  timezone: TimezoneSchema,
});

export const UpdateStoreSchema = CreateStoreSchema.partial();

/* -------------------------------- staff -------------------------------- */

export const AvailabilityWindowSchema = z.object({
  weekday: z.enum(WEEKDAYS),
  start: TimeOfDaySchema,
  end: TimeOfDaySchema,
});

export const StaffSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  userId: z.string().nullable(),
  name: z.string(),
  position: z.string(),
  certifications: z.array(z.string()),
  availability: z.array(AvailabilityWindowSchema),
  hourlyWageCents: z.number().int().nonnegative(),
  isMinor: z.boolean(),
  active: z.boolean(),
  weeklyHours: z.number(),
});

export const CreateStaffSchema = z.object({
  storeId: IdSchema,
  name: z.string().trim().min(1).max(80),
  position: z.string().trim().min(1).max(60).default('店员'),
  certifications: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  availability: z.array(AvailabilityWindowSchema).max(21).default([]),
  hourlyWageCents: NonNegativeMoneySchema,
  isMinor: z.boolean().default(false),
});

export const UpdateStaffSchema = CreateStaffSchema.partial().omit({ storeId: true });

/* -------------------------------- shifts ------------------------------- */

export const ShiftSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  staffId: z.string(),
  staffName: z.string(),
  date: z.string(),
  start: z.string(),
  end: z.string(),
  status: z.enum(SHIFT_STATUSES),
  notes: z.string().nullable(),
  publishedAt: z.string().nullable(),
  conflictCodes: z.array(z.string()),
});

export const CreateShiftSchema = z.object({
  storeId: IdSchema,
  staffId: IdSchema,
  date: IsoDateSchema,
  start: TimeOfDaySchema,
  end: TimeOfDaySchema,
  notes: z.string().trim().max(500).optional(),
});

export const CreateShiftsBatchSchema = z.object({
  storeId: IdSchema,
  shifts: z.array(CreateShiftSchema.omit({ storeId: true })).min(1).max(200),
});

export const UpdateShiftSchema = CreateShiftSchema.partial().omit({ storeId: true });

export const PublishScheduleSchema = z.object({
  storeId: IdSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
});

export const SwapRequestSchema = z.object({
  shiftId: IdSchema,
  targetStaffId: IdSchema,
  reason: z.string().trim().min(3).max(500),
});

export const SwapDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(500).optional(),
});

export const SwapRequestResponseSchema = z.object({
  id: z.string(),
  shiftId: z.string(),
  storeId: z.string(),
  requestedByStaffId: z.string(),
  targetStaffId: z.string(),
  reason: z.string(),
  status: z.enum(SWAP_STATUSES),
  compliance: z.object({
    eligible: z.boolean(),
    blockers: z.array(z.string()),
    reasons: z.array(z.string()),
  }),
  createdAt: z.string(),
});

export const ScheduleRuleSchema = z.object({
  storeId: z.string(),
  minRestHours: z.number().min(0).max(24),
  weeklyOvertimeHours: z.number().min(1).max(80),
  dailyOvertimeHours: z.number().min(1).max(24),
  maxWeeklyHours: z.number().min(1).max(100),
  maxConsecutiveDays: z.number().int().min(1).max(14),
  requiredCertifications: z.array(z.string()),
  minorEarliestStart: z.string(),
  minorLatestEnd: z.string(),
});

export const GenerateScheduleSchema = z.object({
  storeId: IdSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  demands: z
    .array(
      z.object({
        date: IsoDateSchema,
        start: TimeOfDaySchema,
        end: TimeOfDaySchema,
        count: z.number().int().min(1).max(20),
        requiredCertifications: z.array(z.string()).optional(),
        label: z.string().max(80).optional(),
      }),
    )
    .min(1)
    .max(200),
});

/* ------------------------------- inventory ----------------------------- */

export const SkuSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  name: z.string(),
  category: z.enum(SKU_CATEGORIES),
  unit: z.string(),
  onHand: z.number(),
  safetyStock: z.number(),
  unitCostCents: z.number().int().nonnegative(),
  dailyUsage: z.number().nonnegative(),
  expiryDate: z.string().nullable(),
  active: z.boolean(),
});

export const CreateSkuSchema = z.object({
  storeId: IdSchema,
  name: z.string().trim().min(1).max(120),
  category: z.enum(SKU_CATEGORIES),
  unit: z.string().trim().min(1).max(20),
  onHand: z.number().min(0).max(1_000_000).default(0),
  safetyStock: z.number().min(0).max(1_000_000).default(0),
  unitCostCents: NonNegativeMoneySchema,
  dailyUsage: z.number().min(0).max(1_000_000).default(0),
  expiryDate: IsoDateSchema.nullable().optional(),
});

export const UpdateSkuSchema = CreateSkuSchema.partial().omit({ storeId: true });

export const InventoryCountLineSchema = z.object({
  skuId: IdSchema,
  countedQty: z.number().min(0).max(1_000_000),
  note: z.string().trim().max(300).optional(),
});

export const CreateInventoryCountSchema = z.object({
  storeId: IdSchema,
  countedAt: z.string().datetime().optional(),
  lines: z.array(InventoryCountLineSchema).min(1).max(500),
});

export const InventoryCountSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  countedAt: z.string(),
  countedBy: z.string(),
  lines: z.array(
    InventoryCountLineSchema.extend({
      skuName: z.string(),
      expectedQty: z.number(),
      varianceQty: z.number(),
    }),
  ),
});

export const SupplierSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  termsDays: z.number(),
  earlyPayDiscountPct: z.number(),
});

export const CreateSupplierSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email().optional(),
  phone: z.string().trim().max(40).optional(),
  termsDays: z.number().int().min(0).max(180).default(30),
  earlyPayDiscountPct: z.number().min(0).max(20).default(0),
});

export const PurchaseOrderLineSchema = z.object({
  id: z.string(),
  skuId: z.string(),
  skuName: z.string(),
  qty: z.number(),
  unit: z.string(),
  unitCostCents: z.number().int(),
  receivedQty: z.number(),
});

export const PurchaseOrderSchema = z.object({
  id: z.string(),
  number: z.string(),
  storeId: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  status: z.string(),
  orderedAt: z.string().nullable(),
  expectedAt: z.string().nullable(),
  subtotalCents: z.number().int(),
  taxCents: z.number().int(),
  totalCents: z.number().int(),
  lines: z.array(PurchaseOrderLineSchema),
});

export const CreatePurchaseOrderSchema = z.object({
  storeId: IdSchema,
  supplierId: IdSchema,
  expectedAt: IsoDateSchema.optional(),
  taxRatePct: z.number().min(0).max(30).default(5),
  lines: z
    .array(
      z.object({
        skuId: IdSchema,
        qty: z.number().positive().max(1_000_000),
        unitCostCents: NonNegativeMoneySchema,
      }),
    )
    .min(1)
    .max(200),
});

export const ReceivePurchaseOrderSchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: IdSchema,
        receivedQty: z.number().min(0).max(1_000_000),
        note: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(200),
  photoFileId: IdSchema.optional(),
  receivedAt: z.string().datetime().optional(),
});

export const PayableSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  purchaseOrderId: z.string().nullable(),
  amountCents: z.number().int(),
  dueDate: z.string(),
  paidAt: z.string().nullable(),
  earlyDiscountCents: z.number().int(),
});

export const PayPayablesSchema = z.object({
  payableIds: z.array(IdSchema).min(1).max(100),
  method: z.enum(['eft', 'card', 'cash', 'other']).default('eft'),
  paidAt: z.string().datetime().optional(),
});

/* -------------------------------- sales -------------------------------- */

export const SalesImportRowSchema = z.object({
  channel: z.enum(SALES_CHANNELS),
  grossCents: NonNegativeMoneySchema,
  feesCents: NonNegativeMoneySchema.default(0),
  note: z.string().trim().max(300).optional(),
  externalId: z.string().max(200).optional(),
});

export const ImportSalesSchema = z.object({
  storeId: IdSchema,
  date: IsoDateSchema,
  rows: z.array(SalesImportRowSchema).min(1).max(100),
});

export const DailySalesSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  date: z.string(),
  channel: z.enum(SALES_CHANNELS),
  grossCents: z.number().int(),
  feesCents: z.number().int(),
  netCents: z.number().int(),
  source: z.string(),
  externalId: z.string().nullable(),
  note: z.string().nullable(),
});

export const ReconciliationChannelSchema = z.object({
  channel: z.enum(SALES_CHANNELS),
  label: z.string(),
  expectedCents: z.number().int(),
  actualCents: z.number().int(),
  feeCents: z.number().int(),
  varianceCents: z.number().int(),
  kind: z.string(),
  attributed: z.boolean(),
  note: z.string(),
});

export const ReconciliationSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  date: z.string(),
  expectedCents: z.number().int(),
  feesCents: z.number().int(),
  expectedNetCents: z.number().int(),
  receivedCents: z.number().int(),
  varianceCents: z.number().int(),
  unexplainedCents: z.number().int(),
  status: z.enum(['open', 'closed']),
  closedAt: z.string().nullable(),
  channels: z.array(ReconciliationChannelSchema),
});

export const ReconcileDaySchema = z.object({
  storeId: IdSchema,
  date: IsoDateSchema,
});

export const CorrectVarianceSchema = z.object({
  channel: z.enum(SALES_CHANNELS),
  correctedActualCents: NonNegativeMoneySchema,
  reason: z.string().trim().min(3).max(500),
});

export const CloseDaySchema = z.object({
  storeId: IdSchema,
  date: IsoDateSchema,
  countedCashCents: NonNegativeMoneySchema.optional(),
  note: z.string().trim().max(500).optional(),
});

/* ------------------------------- expenses ------------------------------ */

export const ExpenseSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  date: z.string(),
  category: z.enum(EXPENSE_CATEGORIES),
  amountCents: z.number().int(),
  note: z.string().nullable(),
});

export const CreateExpenseSchema = z.object({
  storeId: IdSchema,
  date: IsoDateSchema,
  category: z.enum(EXPENSE_CATEGORIES),
  amountCents: NonNegativeMoneySchema,
  note: z.string().trim().max(500).optional(),
});

/* ------------------------------- insights ------------------------------ */

export const DashboardSchema = z.object({
  scope: z.object({ storeId: z.string().nullable(), from: z.string(), to: z.string() }),
  revenueCents: z.number().int(),
  expensesCents: z.number().int(),
  laborCents: z.number().int(),
  netCents: z.number().int(),
  marginPct: z.number(),
  revenueByDay: z.array(z.object({ date: z.string(), cents: z.number().int() })),
  stores: z.array(
    z.object({
      storeId: z.string(),
      name: z.string(),
      revenueCents: z.number().int(),
      netCents: z.number().int(),
      marginPct: z.number(),
    }),
  ),
  alerts: z.array(
    z.object({
      severity: z.enum(['info', 'warning', 'danger']),
      code: z.string(),
      title: z.string(),
      detail: z.string(),
    }),
  ),
});

export const InsightsQuerySchema = z.object({
  storeId: IdSchema.optional(),
  from: IsoDateSchema,
  to: IsoDateSchema,
});

/* -------------------------------- tasks -------------------------------- */

export const TaskSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  title: z.string(),
  kind: z.enum(TASK_KINDS),
  assigneeStaffId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  dueAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdBy: z.string(),
});

export const CreateTaskSchema = z.object({
  storeId: IdSchema,
  title: z.string().trim().min(1).max(200),
  kind: z.enum(TASK_KINDS),
  assigneeStaffId: IdSchema.nullable().optional(),
  dueAt: z.string().datetime().optional(),
});

export const CompleteTaskSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

/* --------------------------------- chat -------------------------------- */

export const ChatMessageSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  senderName: z.string(),
  senderUserId: z.string().nullable(),
  senderStaffId: z.string().nullable(),
  body: z.string(),
  audioFileId: z.string().nullable(),
  createdAt: z.string(),
});

export const SendChatMessageSchema = z.object({
  storeId: IdSchema,
  body: z.string().trim().min(1).max(2000),
  audioFileId: IdSchema.optional(),
});

/* ------------------------------- payroll ------------------------------- */

export const PayrollLineSchema = z.object({
  id: z.string(),
  staffId: z.string(),
  staffName: z.string(),
  hours: z.number(),
  regularHours: z.number(),
  overtimeHours: z.number(),
  overtimePremiumCents: z.number().int(),
  grossCents: z.number().int(),
  cppCents: z.number().int(),
  eiCents: z.number().int(),
  federalTaxCents: z.number().int(),
  provincialTaxCents: z.number().int(),
  netCents: z.number().int(),
  warnings: z.array(z.string()),
});

export const PayrollRunSchema = z.object({
  id: z.string(),
  storeId: z.string().nullable(),
  periodStart: z.string(),
  periodEnd: z.string(),
  taxYear: z.number(),
  status: z.enum(['draft', 'approved', 'paid']),
  provisionalRates: z.boolean(),
  totals: z.object({
    grossCents: z.number().int(),
    deductionsCents: z.number().int(),
    netCents: z.number().int(),
  }),
  lines: z.array(PayrollLineSchema),
  createdAt: z.string(),
});

export const CreatePayrollRunSchema = z.object({
  storeId: IdSchema.optional(),
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  taxYear: z.number().int().min(2020).max(2100),
  payPeriodsPerYear: z.number().int().min(1).max(52).default(26),
});

/* ------------------------------- billing ------------------------------- */

export const BillingStatusSchema = z.object({
  plan: z.enum(ORG_PLANS),
  trialEndsAt: z.string().nullable(),
  stripeCustomerId: z.string().nullable(),
  subscriptionStatus: z.string().nullable(),
  storeCount: z.number().int(),
  monthlyTotalCents: z.number().int(),
});

export const CreateCheckoutSchema = z.object({
  interval: z.enum(BILLING_INTERVALS),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});

/* ----------------------------- integrations ---------------------------- */

export const IntegrationSchema = z.object({
  id: z.string(),
  provider: z.string(),
  storeId: z.string().nullable(),
  status: z.enum(['connected', 'disconnected', 'error']),
  connectedAt: z.string().nullable(),
  lastSyncAt: z.string().nullable(),
  lastError: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
});

export const UploadedFileSchema = z.object({
  id: z.string(),
  filename: z.string(),
  contentType: z.string(),
  size: z.number().int(),
  createdAt: z.string(),
});

/* -------------------------------- AI ----------------------------------- */

export const AiProposalSchema = z.object({
  id: z.string(),
  type: z.string(),
  summary: z.string(),
  payload: z.record(z.string(), z.unknown()),
  status: z.enum(['proposed', 'confirmed', 'executed', 'rejected', 'expired']),
  expiresAt: z.string(),
  createdAt: z.string(),
});

export const AssistantMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  createdAt: z.string(),
  proposals: z.array(AiProposalSchema).optional(),
});

export const SendAssistantMessageSchema = z.object({
  threadId: IdSchema.optional(),
  storeId: IdSchema.optional(),
  message: z.string().trim().min(1).max(4000),
});

export const DecideProposalSchema = z.object({
  decision: z.enum(['confirm', 'reject']),
});
