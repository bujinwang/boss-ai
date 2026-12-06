# 掌柜 AI API contract (v1)

Base URL: `/api/v1`. All responses are JSON. Errors use:

```json
{ "error": { "code": "FORBIDDEN", "message": "…", "details": [], "requestId": "…" } }
```

## Conventions

- Authentication: httpOnly session cookie `bossai_session`.
- Every non-GET request must send `x-requested-with: XMLHttpRequest`.
- Active tenant headers: `x-org-id` required when the user belongs to >1 org; `x-store-id` selects the store.
- Authorization: `requireAuth(request)` / `requireRole(request, ['owner','manager'])` / `assertStoreAccess(auth, storeId)` from `src/auth/context.ts`.
- Tenant isolation is mandatory: every SELECT/UPDATE/DELETE must include `organizationId = auth.activeOrg.organizationId` and (where applicable) a store the caller can access. Never trust a storeId from the body without `assertStoreAccess`.
- Money is integer CAD cents. Dates are `YYYY-MM-DD`. Timestamps are ISO strings.
- Input validation always uses the zod schemas in `@bossai/shared` with `parseInput(schema, request.body)`.
- Mutations record an audit log via `recordAudit`.
- Backend is the source of truth for business rules in `@bossai/shared` (scheduling, payroll, forecast, reconciliation).

## Response envelopes

- Single resource: the resource object, optionally under a named key, as specified.
- Lists: `{ items: [...] }` unless the contract below says otherwise.
- `{ ok: true }` for deletes/acknowledgements.

## Staff — `modules/staff.ts` → `registerStaffRoutes`

- `GET /stores/:storeId/staff` — roles: owner/manager see all; staff sees self only. → `{ staff: Staff[] }` (`weeklyHours` = scheduled hours in the current Monday–Sunday week). Include `userId`.
- `POST /stores/:storeId/staff` — owner/manager. Body `CreateStaffSchema.omit({storeId:true})` → `{ staff }` 201.
- `PATCH /stores/:storeId/staff/:staffId` — owner/manager. Body `UpdateStaffSchema` → `{ staff }`.
- `DELETE /stores/:storeId/staff/:staffId` — owner/manager. Soft-deactivate (`active=false`) → `{ ok: true }`.
- `GET /me/staff` — authenticated staff profile for the active org → `{ staff: Staff | null }`.

## Schedule — `modules/schedule.ts` → `registerScheduleRoutes`

- `GET /stores/:storeId/shifts?from&to` — all roles; staff only sees own shifts. Defaults: current week. → `{ shifts: Shift[] }`. `conflictCodes` computed with `validateShiftSet` for the returned set (per staff, errors only).
- `POST /stores/:storeId/shifts` — owner/manager. Body `CreateShiftSchema.omit({storeId:true})` → `{ shift }` 201, status `draft`.
- `POST /stores/:storeId/shifts/batch` — owner/manager. Body `CreateShiftsBatchSchema.omit({storeId:true})` → `{ shifts, violations }` 201.
- `PATCH /shifts/:shiftId` — owner/manager. Body `UpdateShiftSchema` → `{ shift }`.
- `DELETE /shifts/:shiftId` — owner/manager → `{ ok: true }`.
- `POST /stores/:storeId/shifts/publish` — owner/manager. Body `PublishScheduleSchema.omit({storeId:true})` → `{ published: number }`; sets status `published`, `publishedAt`.
- `POST /stores/:storeId/schedule/validate` — owner/manager. Body `{ from,to }` → `{ violations }` from `validateShiftSet`.
- `POST /stores/:storeId/schedule/generate` — owner/manager. Body `GenerateScheduleSchema.omit({storeId:true})` → `{ shifts, unfilled, violations }` (not persisted; the client saves drafts via batch).
- `GET /shifts/:shiftId/replacements` — owner/manager → `{ candidates }` from `findReplacementCandidates`.
- `GET /stores/:storeId/swaps?status` — owner/manager sees all; staff sees own requests → `{ swaps: SwapRequest[] }`.
- `POST /swaps` — staff/owner/manager. Body `SwapRequestSchema`. A staff caller may only request their own shift. Compute compliance with `findReplacementCandidates`; store `{eligible,blockers,reasons}` → `{ swap }` 201.
- `POST /swaps/:swapId/decision` — owner/manager. Body `SwapDecisionSchema`. On approve: reassign `shifts.staffId = targetStaffId`, set shift status `published`; set request approved/reviewed. → `{ swap, shift }`.

## Timeclock — `modules/timeclock.ts` → `registerTimeclockRoutes`

- `POST /timeclock/clock-in` — body `{ storeId, staffId? }`. Staff defaults to self; owner/manager may specify. Prevents two open entries. → `{ entry }`.
- `POST /timeclock/clock-out` — same body → `{ entry }`; closes the open entry.
- `GET /stores/:storeId/time-entries?from&to` — owner/manager; staff self → `{ entries }`.

## Inventory — `modules/inventory.ts` → `registerInventoryRoutes`

- `GET /stores/:storeId/skus` — all roles → `{ skus: Sku[] }`.
- `POST /stores/:storeId/skus` — owner/manager. `CreateSkuSchema.omit({storeId:true})` → `{ sku }` 201.
- `PATCH /stores/:storeId/skus/:skuId` — owner/manager. `UpdateSkuSchema` → `{ sku }`.
- `DELETE /stores/:storeId/skus/:skuId` — owner/manager soft-deactivate → `{ ok: true }`.
- `POST /stores/:storeId/inventory-counts` — owner/manager. `CreateInventoryCountSchema.omit({storeId:true})`. In one transaction: insert count, update `skus.onHand`, → `{ count, variances }` where variance = countedQty − previous onHand.
- `GET /stores/:storeId/inventory-counts?limit=20` → `{ counts }`.
- `GET /stores/:storeId/inventory/alerts` → `{ alerts: [{severity,code,title,detail,skuId?}] }` using `expiryRisk` and safety stock.

## Suppliers — `modules/suppliers.ts` → `registerSupplierRoutes`

- `GET /suppliers` — active org → `{ suppliers }`.
- `POST /suppliers` — owner/manager. `CreateSupplierSchema` → `{ supplier }` 201.
- `PATCH /suppliers/:supplierId` — owner/manager.
- `DELETE /suppliers/:supplierId` — soft-deactivate.

## Procurement — `modules/procurement.ts` → `registerProcurementRoutes`

- `GET /stores/:storeId/purchase-orders?status` → `{ purchaseOrders: PurchaseOrder[] }`.
- `POST /stores/:storeId/purchase-orders` — owner/manager. `CreatePurchaseOrderSchema.omit({storeId:true})`. Generate number `PO-YYYYMMDD-####` unique per org; compute subtotal/tax/total; status `draft` → `{ purchaseOrder }` 201.
- `POST /purchase-orders/:poId/send` — owner/manager → status `sent`, orderedAt now → `{ purchaseOrder }`.
- `POST /purchase-orders/:poId/receive` — owner/manager. `ReceivePurchaseOrderSchema`. Update receivedQty, status (`received` if all lines complete else `partially_received`), increment `skus.onHand` by received quantity, insert goods receipt (variance in cents vs ordered), create a payable for the remaining amount with `dueDate = today + supplier.termsDays`, early discount computed → `{ purchaseOrder, receipt, payable }`.
- `GET /stores/:storeId/payables?status=unpaid|paid|all` → `{ payables: Payable[] }`.
- `POST /payables/pay` — owner/manager. `PayPayablesSchema`, all payables must belong to the org → `{ paid: number }`.
- `GET /stores/:storeId/procurement/forecast` — owner/manager → `{ forecast: [{ skuId, name, unit, onHand, safetyStock, dailyForecast, projectedDaysOfCover, needsReorder, suggestedQuantity, reason, expiry }] }` using `suggestReorder`/`expiryRisk`.

## Sales / reconciliation — `modules/sales.ts`, `modules/reconciliation.ts`

- `POST /stores/:storeId/sales/import` — owner/manager. `ImportSalesSchema.omit({storeId:true})`. Upsert by `(storeId, source, externalId)` when externalId present; insert otherwise. `netCents = gross − fees`. → `{ imported: number, sales }` 201.
- `GET /stores/:storeId/sales?from&to` — owner/manager → `{ sales, totals: { grossCents, feesCents, netCents } }`.
- `POST /stores/:storeId/sales/import-csv` — owner/manager, `content-type: text/csv`, body columns `date,channel,gross,fees,externalId,note`. Parse and import → `{ imported, errors }`.
- `POST /stores/:storeId/reconciliations` — owner/manager. `ReconcileDaySchema.omit({storeId:true})`. Read `daily_sales` for date, map to `ChannelSettlement` (expected gross, actual = net, fee), use `reconcileSettlements`; upsert reconciliation + items. → `{ reconciliation }`.
- `GET /stores/:storeId/reconciliations?from&to` → `{ reconciliations }`.
- `GET /stores/:storeId/reconciliations/:date` → `{ reconciliation }`.
- `PATCH /reconciliations/:id/items/:channel` — owner/manager. `CorrectVarianceSchema`. Update item actualCents/kind/attributed/note, recompute parent totals with `reconcileSettlements` semantics → `{ reconciliation }`.
- `POST /reconciliations/:id/close` — owner/manager. Body `{ countedCashCents?, note? }`. Use `prepareDailyClose`; block if unexplained > 1 cent or cash variance > 2 cents → `{ reconciliation }` / 409.
- `GET /stores/:storeId/expenses?from&to`, `POST /stores/:storeId/expenses` (`CreateExpenseSchema.omit({storeId:true})`), `DELETE /expenses/:expenseId`.

## Insights — `modules/insights.ts` → `registerInsightRoutes`

- `GET /stores/:storeId/dashboard?from&to` — owner/manager → `DashboardSchema`. Revenue = daily_sales gross; expenses from `expenses`; labor from payroll lines if present (else 0 with `info` alert); net = revenue − expenses − labor; margin %; revenueByDay; per-store comparison when the caller can see >1 store (use `auth.activeOrg.stores`); alerts for low stock, unexplained reconciliation, open swaps, upcoming tax reminders.
- `GET /organizations/overview?from&to` — owner only. Same aggregation across all stores with per-store rows.

## Tasks / chat — `modules/tasks.ts`, `modules/chat.ts`

- `GET /stores/:storeId/tasks?status=open|done|all` → `{ tasks }`.
- `POST /stores/:storeId/tasks` — owner/manager. `CreateTaskSchema.omit({storeId:true})`.
- `PATCH /tasks/:taskId/complete` — owner/manager or assigned staff → `{ task }`.
- `DELETE /tasks/:taskId` — owner/manager → `{ ok: true }`.
- `GET /stores/:storeId/chat?before&limit=50` → `{ messages }` (oldest→newest).
- `POST /stores/:storeId/chat` — all roles; sender is the current user/staff. `SendChatMessageSchema.omit({storeId:true})` → `{ message }` 201.
- `GET /notifications` → `{ notifications }`; `POST /notifications/:id/read` → `{ ok: true }`.

## Payroll — `modules/payroll.ts` → `registerPayrollRoutes`

- `POST /stores/:storeId/payroll/runs` — owner/manager. `CreatePayrollRunSchema.omit({storeId:true})`. Hours from time entries (split at local midnights; fallback: published shifts) using the store timezone. Gross = regular hours × wage + overtime hours × wage × 1.5, where overtime is the greater of over-8h/day and over-44h/week per Monday–Sunday week; thresholds come from `schedule_rules` (Alberta defaults 8/44). YTD CPP/EI from prior payroll lines for the year. Use `calculateHourlyPay` + `calculatePayrollRun`. Persist run + lines (`regularHours`, `overtimeHours`, `overtimePremiumCents`); status `draft`; totals. → `{ payrollRun }` 201.
- `GET /stores/:storeId/payroll/runs?year` → `{ payrollRuns }`.
- `GET /payroll/runs/:runId` → `{ payrollRun }`.
- `POST /payroll/runs/:runId/approve` — owner only → `{ payrollRun }`.
- `GET /stores/:storeId/tax/summary?year&month` → `{ remittances: [{ type, dueDate, amountCents, status }], gst: { amountCents, dueDate } | null }` derived from payroll runs + reminders.
- `POST /stores/:storeId/tax/reminders` — owner. `{ type, dueDate, amountCents }` → `{ reminder }`.

## Privacy — `modules/privacy.ts` → `registerPrivacyRoutes`

- `GET /me/export` — any authenticated user. JSON attachment (`bossai-account-export.json`) with account, memberships, staff profiles, shifts, time entries, swaps, payroll lines, chat, AI threads/messages, notifications, and own audit logs. Excludes password hashes, sessions, tokens, and file binaries. Rate-limited.
- `GET /organization/export` — owner only. JSON attachment (`bossai-organization-export.json`) with all organization-scoped business tables, member identities, file metadata, and sanitized integration metadata (no tokens). Rate-limited.
- `DELETE /me` — any authenticated user. Body `{ password, confirmation: "DELETE" }`. Deletes the login, sessions, memberships, AI threads, and notifications; sets `staff.user_id = null` so payroll/employment records remain. 409 while the caller is the sole owner of an organization.
- `DELETE /organization` — owner only. Body `{ password, confirmation: <exact organization name> }`. Cancels the Stripe subscription (502 if cancellation fails), deletes the organization and cascading data, removes uploaded file blobs, revokes the current session, and writes a non-org deletion audit row. → `{ ok: true }`.

## Files / integrations / billing

- `POST /files` — multipart `file` (+ optional `storeId`). Store under `var/uploads/<orgId>/<uuid>`; insert `files`. → `{ file: UploadedFile }` 201.
- `GET /files/:fileId` — auth, org-scoped; stream with `content-type` and `content-disposition`. 404 if other org.
- `DELETE /files/:fileId` — uploader/owner → `{ ok: true }`.
- `GET /integrations` → `{ integrations }` (one entry per provider/store, no secrets).
- `GET /integrations/square/connect?storeId` — owner/manager. 503 when `SQUARE_CLIENT_ID/SECRET` missing. Creates signed `state` (AES-GCM with expiry), redirects to Square OAuth.
- `GET /integrations/square/callback?code&state` — validates state, exchanges code, encrypts tokens with `encryptSecret`, upserts `integrations`, redirects to `${APP_URL}/settings/integrations?square=connected`.
- `POST /integrations/square/sync` — owner/manager, body `{ storeId, from, to }`. Fetch Square payments for the store-local date window (`from`/`to` are local dates converted to UTC instants), attribute each payment to its store-local day, upsert daily_sales. 503 without credentials. → `{ imported }`.
- `POST /integrations/square/webhook` — verify `x-square-hmacsha256-signature`, 200.
- `GET /billing` — owner → `BillingStatusSchema`.
- `POST /billing/checkout` — owner, `CreateCheckoutSchema`; Stripe Checkout Session (price ids from config), upsert customer id → `{ url }`; 503 if not configured.
- `POST /billing/portal` — owner → `{ url }`.
- `POST /integrations/stripe/webhook` — raw body, verify signature, update org plan/status; 200.

## Assistant — `modules/assistant.ts` (implemented by the lead)

- `POST /assistant/messages` — body `SendAssistantMessageSchema` → `{ threadId, message, proposals }`.
- `GET /assistant/threads`, `GET /assistant/threads/:id`.
- `POST /assistant/proposals/:id/decision` — `{ decision }` → executes only after explicit confirmation, writes audit log.
