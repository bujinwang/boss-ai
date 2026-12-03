import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AvailabilityWindow } from '@bossai/shared';
import {
  EXPENSE_CATEGORIES,
  INTEGRATION_PROVIDERS,
  ORG_PLANS,
  ROLES,
  SALES_CHANNELS,
  SHIFT_STATUSES,
  SKU_CATEGORIES,
  SWAP_STATUSES,
  TASK_KINDS,
} from '@bossai/shared';

export const roleEnum = pgEnum('user_role', ROLES);
export const orgPlanEnum = pgEnum('org_plan', ORG_PLANS);
export const shiftStatusEnum = pgEnum('shift_status', SHIFT_STATUSES);
export const swapStatusEnum = pgEnum('swap_status', SWAP_STATUSES);
export const skuCategoryEnum = pgEnum('sku_category', SKU_CATEGORIES);
export const salesChannelEnum = pgEnum('sales_channel', SALES_CHANNELS);
export const expenseCategoryEnum = pgEnum('expense_category', EXPENSE_CATEGORIES);
export const taskKindEnum = pgEnum('task_kind', TASK_KINDS);
export const integrationProviderEnum = pgEnum('integration_provider', INTEGRATION_PROVIDERS);
export const poStatusEnum = pgEnum('po_status', [
  'draft',
  'sent',
  'partially_received',
  'received',
  'cancelled',
]);
export const payrollStatusEnum = pgEnum('payroll_status', ['draft', 'approved', 'paid']);
export const reconciliationStatusEnum = pgEnum('reconciliation_status', ['open', 'closed']);
export const authTokenTypeEnum = pgEnum('auth_token_type', [
  'email_verify',
  'password_reset',
  'invite',
]);
export const proposalStatusEnum = pgEnum('proposal_status', [
  'proposed',
  'confirmed',
  'executed',
  'rejected',
  'expired',
]);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
};

/* -------------------------------- identity ------------------------------- */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_unique').on(t.email)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
);

export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    type: authTokenTypeEnum('type').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('auth_tokens_hash_unique').on(t.tokenHash),
    index('auth_tokens_email_idx').on(t.email, t.type),
  ],
);

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  plan: orgPlanEnum('plan').notNull().default('trial'),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  subscriptionStatus: text('subscription_status'),
  ...timestamps,
});

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    city: text('city').notNull(),
    addressLine1: text('address_line1'),
    province: text('province').notNull().default('AB'),
    postalCode: text('postal_code'),
    country: text('country').notNull().default('CA'),
    timezone: text('timezone').notNull().default('America/Edmonton'),
    currency: text('currency').notNull().default('CAD'),
    ...timestamps,
  },
  (t) => [
    index('stores_org_idx').on(t.organizationId),
    uniqueIndex('stores_org_short_unique').on(t.organizationId, t.shortName),
  ],
);

export const memberships = pgTable(
  'memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roleEnum('role').notNull(),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('memberships_org_user_unique').on(t.organizationId, t.userId),
    index('memberships_user_idx').on(t.userId),
  ],
);

/* --------------------------------- staff --------------------------------- */

export const staff = pgTable(
  'staff',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    position: text('position').notNull().default('店员'),
    certifications: text('certifications')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    availability: jsonb('availability')
      .$type<AvailabilityWindow[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    hourlyWageCents: integer('hourly_wage_cents').notNull().default(0),
    isMinor: boolean('is_minor').notNull().default(false),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index('staff_store_idx').on(t.storeId),
    index('staff_org_idx').on(t.organizationId),
    index('staff_user_idx').on(t.userId),
  ],
);

export const staffStores = pgTable(
  'staff_stores',
  {
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.storeId] })],
);

export const scheduleRules = pgTable('schedule_rules', {
  storeId: uuid('store_id')
    .primaryKey()
    .references(() => stores.id, { onDelete: 'cascade' }),
  minRestHours: doublePrecision('min_rest_hours').notNull().default(8),
  weeklyOvertimeHours: doublePrecision('weekly_overtime_hours').notNull().default(44),
  dailyOvertimeHours: doublePrecision('daily_overtime_hours').notNull().default(8),
  maxWeeklyHours: doublePrecision('max_weekly_hours').notNull().default(60),
  maxConsecutiveDays: integer('max_consecutive_days').notNull().default(6),
  requiredCertifications: text('required_certifications')
    .array()
    .notNull()
    .default(sql`'{food_handler}'::text[]`),
  minorEarliestStart: time('minor_earliest_start').notNull().default('06:00'),
  minorLatestEnd: time('minor_latest_end').notNull().default('22:00'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const shifts = pgTable(
  'shifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    status: shiftStatusEnum('status').notNull().default('draft'),
    notes: text('notes'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    index('shifts_store_date_idx').on(t.storeId, t.date),
    index('shifts_staff_date_idx').on(t.staffId, t.date),
  ],
);

export const shiftSwapRequests = pgTable(
  'shift_swap_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id, { onDelete: 'cascade' }),
    requestedByStaffId: uuid('requested_by_staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    targetStaffId: uuid('target_staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    status: swapStatusEnum('status').notNull().default('pending'),
    compliance: jsonb('compliance')
      .$type<{ eligible: boolean; blockers: string[]; reasons: string[] }>()
      .notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    ...timestamps,
  },
  (t) => [index('swap_requests_store_idx').on(t.storeId, t.status)],
);

export const timeEntries = pgTable(
  'time_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    clockInAt: timestamp('clock_in_at', { withTimezone: true }).notNull(),
    clockOutAt: timestamp('clock_out_at', { withTimezone: true }),
    source: text('source').notNull().default('app'),
    deviceInfo: jsonb('device_info').$type<Record<string, unknown>>(),
    locationLat: doublePrecision('location_lat'),
    locationLng: doublePrecision('location_lng'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('time_entries_staff_idx').on(t.staffId, t.clockInAt)],
);

/* ------------------------------- inventory ------------------------------- */

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email'),
    phone: text('phone'),
    termsDays: integer('terms_days').notNull().default(30),
    earlyPayDiscountPct: doublePrecision('early_pay_discount_pct').notNull().default(0),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [index('suppliers_org_idx').on(t.organizationId)],
);

export const skus = pgTable(
  'skus',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: skuCategoryEnum('category').notNull(),
    unit: text('unit').notNull(),
    onHand: doublePrecision('on_hand').notNull().default(0),
    safetyStock: doublePrecision('safety_stock').notNull().default(0),
    unitCostCents: integer('unit_cost_cents').notNull().default(0),
    dailyUsage: doublePrecision('daily_usage').notNull().default(0),
    expiryDate: date('expiry_date', { mode: 'string' }),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [index('skus_store_idx').on(t.storeId), index('skus_org_idx').on(t.organizationId)],
);

export const inventoryCounts = pgTable(
  'inventory_counts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    countedAt: timestamp('counted_at', { withTimezone: true }).notNull(),
    countedBy: uuid('counted_by').references(() => users.id, { onDelete: 'set null' }),
    lines: jsonb('lines')
      .$type<{ skuId: string; countedQty: number; note?: string }[]>()
      .notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('inventory_counts_store_idx').on(t.storeId, t.countedAt)],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    number: text('number').notNull(),
    status: poStatusEnum('status').notNull().default('draft'),
    orderedAt: timestamp('ordered_at', { withTimezone: true }),
    expectedAt: date('expected_at', { mode: 'string' }),
    subtotalCents: integer('subtotal_cents').notNull().default(0),
    taxCents: integer('tax_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('purchase_orders_number_unique').on(t.organizationId, t.number),
    index('purchase_orders_store_idx').on(t.storeId, t.createdAt),
  ],
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id, { onDelete: 'restrict' }),
    qty: doublePrecision('qty').notNull(),
    unit: text('unit').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull(),
    receivedQty: doublePrecision('received_qty').notNull().default(0),
    note: text('note'),
  },
  (t) => [index('po_lines_po_idx').on(t.purchaseOrderId)],
);

export const goodsReceipts = pgTable(
  'goods_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    receivedBy: uuid('received_by').references(() => users.id, { onDelete: 'set null' }),
    lines: jsonb('lines')
      .$type<{ lineId: string; receivedQty: number; note?: string }[]>()
      .notNull(),
    varianceCents: integer('variance_cents').notNull().default(0),
    photoFileId: uuid('photo_file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('goods_receipts_po_idx').on(t.purchaseOrderId)],
);

export const payables = pgTable(
  'payables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id, {
      onDelete: 'set null',
    }),
    amountCents: integer('amount_cents').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    earlyDiscountCents: integer('early_discount_cents').notNull().default(0),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    paymentMethod: text('payment_method'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('payables_store_due_idx').on(t.storeId, t.dueDate)],
);

/* --------------------------------- sales --------------------------------- */

export const dailySales = pgTable(
  'daily_sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    channel: salesChannelEnum('channel').notNull(),
    grossCents: integer('gross_cents').notNull(),
    feesCents: integer('fees_cents').notNull().default(0),
    netCents: integer('net_cents').notNull(),
    source: text('source').notNull().default('manual'),
    externalId: text('external_id'),
    note: text('note'),
    importedAt: timestamp('imported_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('daily_sales_store_date_idx').on(t.storeId, t.date),
    uniqueIndex('daily_sales_external_unique').on(t.storeId, t.source, t.externalId),
  ],
);

export const reconciliations = pgTable(
  'reconciliations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    expectedCents: integer('expected_cents').notNull().default(0),
    feesCents: integer('fees_cents').notNull().default(0),
    expectedNetCents: integer('expected_net_cents').notNull().default(0),
    receivedCents: integer('received_cents').notNull().default(0),
    varianceCents: integer('variance_cents').notNull().default(0),
    unexplainedCents: integer('unexplained_cents').notNull().default(0),
    status: reconciliationStatusEnum('status').notNull().default('open'),
    countedCashCents: integer('counted_cash_cents'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    ...timestamps,
  },
  (t) => [uniqueIndex('reconciliations_store_date_unique').on(t.storeId, t.date)],
);

export const reconciliationItems = pgTable(
  'reconciliation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reconciliationId: uuid('reconciliation_id')
      .notNull()
      .references(() => reconciliations.id, { onDelete: 'cascade' }),
    channel: salesChannelEnum('channel').notNull(),
    expectedCents: integer('expected_cents').notNull(),
    actualCents: integer('actual_cents').notNull(),
    feeCents: integer('fee_cents').notNull().default(0),
    varianceCents: integer('variance_cents').notNull(),
    kind: text('kind').notNull(),
    attributed: boolean('attributed').notNull().default(false),
    note: text('note'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('reconciliation_items_channel_unique').on(t.reconciliationId, t.channel),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    category: expenseCategoryEnum('category').notNull(),
    amountCents: integer('amount_cents').notNull(),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('expenses_store_date_idx').on(t.storeId, t.date)],
);

/* --------------------------------- tasks --------------------------------- */

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    kind: taskKindEnum('kind').notNull().default('other'),
    assigneeStaffId: uuid('assignee_staff_id').references(() => staff.id, {
      onDelete: 'set null',
    }),
    dueAt: timestamp('due_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [index('tasks_store_due_idx').on(t.storeId, t.dueAt)],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
    senderStaffId: uuid('sender_staff_id').references(() => staff.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull(),
    body: text('body').notNull(),
    audioFileId: uuid('audio_file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('chat_messages_store_idx').on(t.storeId, t.createdAt)],
);

/* -------------------------------- payroll -------------------------------- */

export const payrollRuns = pgTable(
  'payroll_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    taxYear: integer('tax_year').notNull(),
    status: payrollStatusEnum('status').notNull().default('draft'),
    provisionalRates: boolean('provisional_rates').notNull().default(false),
    totals: jsonb('totals')
      .$type<{
        grossCents: number;
        deductionsCents: number;
        netCents: number;
      }>()
      .notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('payroll_runs_org_idx').on(t.organizationId, t.periodEnd)],
);

export const payrollLines = pgTable(
  'payroll_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    hours: doublePrecision('hours').notNull(),
    regularHours: doublePrecision('regular_hours').notNull().default(0),
    overtimeHours: doublePrecision('overtime_hours').notNull().default(0),
    overtimePremiumCents: integer('overtime_premium_cents').notNull().default(0),
    grossCents: integer('gross_cents').notNull(),
    cppCents: integer('cpp_cents').notNull(),
    eiCents: integer('ei_cents').notNull(),
    federalTaxCents: integer('federal_tax_cents').notNull(),
    provincialTaxCents: integer('provincial_tax_cents').notNull(),
    netCents: integer('net_cents').notNull(),
    warnings: jsonb('warnings').$type<string[]>().notNull(),
  },
  (t) => [index('payroll_lines_run_idx').on(t.payrollRunId)],
);

export const taxReminders = pgTable(
  'tax_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    amountCents: integer('amount_cents').notNull().default(0),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('tax_reminders_org_idx').on(t.organizationId, t.dueDate)],
);

/* ------------------------------ integrations ----------------------------- */

export const integrations = pgTable(
  'integrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }),
    provider: integrationProviderEnum('provider').notNull(),
    status: text('status').notNull().default('disconnected'),
    accessTokenEncrypted: text('access_token_encrypted'),
    refreshTokenEncrypted: text('refresh_token_encrypted'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    lastError: text('last_error'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('integrations_org_provider_store_unique').on(
      t.organizationId,
      t.provider,
      t.storeId,
    ),
  ],
);

export const files = pgTable(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('files_org_idx').on(t.organizationId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ip: text('ip'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_logs_org_time_idx').on(t.organizationId, t.createdAt)],
);

/* ----------------------------------- AI ---------------------------------- */

export const aiThreads = pgTable(
  'ai_threads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, { onDelete: 'set null' }),
    title: text('title'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('ai_threads_user_idx').on(t.userId, t.updatedAt)],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => aiThreads.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    toolCalls: jsonb('tool_calls').$type<unknown[]>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('ai_messages_thread_idx').on(t.threadId, t.createdAt)],
);

export const aiProposals = pgTable(
  'ai_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => aiThreads.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    summary: text('summary').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: proposalStatusEnum('status').notNull().default('proposed'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    confirmedBy: uuid('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    result: jsonb('result').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('ai_proposals_org_idx').on(t.organizationId, t.createdAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);
