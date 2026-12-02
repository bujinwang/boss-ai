# Frontend implementation contract (production)

Project: `/Users/bujin/Projects/boss-ai/apps/web`. This is a real multi-tenant app, not a demo. All data comes from the API in `docs/API-CONTRACT.md`; no mock data, no fake numbers, no "演示" copy.

## Read first

- `docs/API-CONTRACT.md`
- the API module you consume under `apps/api/src/modules/*.ts` (route paths and response wrappers are authoritative)
- `packages/shared/src/contracts.ts` and `domain.ts` for types/enums
- `apps/web/src/lib/api.ts` (`api<T>()`, `ApiError`, `errorMessage`)
- `apps/web/src/auth/session.ts` (`useSession`, `useLogin`, etc.)
- `apps/web/src/store/appStore.ts` (`useAppStore`, `useActiveMembership`)
- `apps/web/src/components/ui.tsx` (design system; the only shared UI file)
- `apps/web/src/components/AppShell.tsx` (layout/nav; do not edit)
- `apps/web/src/lib/format.ts`
- `apps/web/src/screens/auth/LoginPage.tsx` (style reference)

## Hard rules

- Only create/modify the screen files assigned to you (and optional helper files inside your screen folder, e.g. `screens/schedule/types.ts`). Do not edit `App.tsx`, `ui.tsx`, `api.ts`, `appStore.ts`, `auth/session.ts`, `AppShell.tsx`, `AssistantPanel.tsx`, `package.json`, shared package, or API files.
- All authenticated requests go through `api<T>(path, {method, body})`; it attaches the session, org/store headers, and CSRF header automatically. Never use raw `fetch` except for file downloads/uploads (use `api` with `formData`).
- Query with TanStack Query. Query keys must include the active store ID (and date range). Mutations: show a toast on success (`useAppStore.getState().showToast`), invalidate affected queries.
- Loading: `Spinner`/skeletons. Error: `ErrorState` with retry. Empty: `EmptyState` with a real action.
- All mutations that move money, publish schedules, approve swaps, or invite users must show a confirmation (`ConfirmDialog`) first.
- Money values from the API are integer CAD cents → render with `formatCad`. Dates `YYYY-MM-DD` → `formatDate`/`formatDateFull`. Timestamps → `formatDateTime`/`formatTime`.
- Role rules: owner/manager see management actions; staff pages only appear for staff. Never render a control the caller cannot use.
- Responsive: mobile first (390px), usable on desktop (max-w-6xl). Avoid horizontal page overflow; tables may scroll inside a card.
- Accessibility: labels on inputs, `aria-label` on icon buttons, focus-visible styles, 44px touch targets.
- Tone: concise, concrete Chinese; no demo language ("一键演示", "mock", "演示数据").
- No new dependencies.
- Zero TypeScript errors under `npm run typecheck -w @bossai/web`.

## Shared components (`components/ui.tsx`)

`PageHeader`, `Card`, `SectionTitle`, `Pill`, `Button` (primary/secondary/ghost/danger/soft; sizes), `Stat`, `Spinner`, `EmptyState`, `ErrorState`, `Field`, `Input`, `Textarea`, `Select`, `Toggle`, `Segmented`, `Modal`, `ConfirmDialog`, `Toast`, `DataTable` + `Column`, `ProgressBar`, `IconBadge`, `toneText`, `toneSoft`, `cls`.

## Data access patterns

```tsx
const storeId = useAppStore((s) => s.activeStoreId);
const showToast = useAppStore((s) => s.showToast);
const query = useQuery({
  queryKey: ['dashboard', storeId, from, to],
  queryFn: () => api<Dashboard>(`/stores/${storeId}/dashboard?from=${from}&to=${to}`),
  enabled: Boolean(storeId),
});
const mutation = useMutation({
  mutationFn: (body: X) => api<Y>(`/...`, { method: 'POST', body }),
  onSuccess: () => {
    showToast('已保存', 'success');
    void queryClient.invalidateQueries({ queryKey: ['...'] });
  },
});
```

`api` throws `ApiError` with `.status`, `.code`, `.message`, `.details` (e.g. 409 close blockers).

## Screen requirements

### DashboardPage (`screens/dashboard/DashboardPage.tsx`)
- `GET /stores/:storeId/dashboard?from&to` (default current month) via `Dashboard`.
- Hero: revenue, net, margin, labor/expenses; trend of `revenueByDay` (hand-drawn CSS bars, no chart lib).
- Alert list from `alerts` with severity styles and deep links (low stock → /procurement, reconciliation → /cash, swaps → /schedule, tax → /payroll).
- If owner has >1 store: toggle "当前门店 / 全部门店" using `GET /organizations/overview?from&to`; show per-store comparison table with the weakest store called out.
- Quick actions: 问掌柜 (open assistant via store), 排班, 进货, 对账.
- Recent shifts/tasks optional read-only (only if cheap); do not invent endpoints.

### StoresPage (`screens/stores/StoresPage.tsx`)
- `GET /stores`; each card: name, city, timezone, active status; owner can create store (`POST /stores` + `CreateStoreSchema`) and edit (`PATCH /stores/:id`).
- Switching store sets `activeStoreId` and clears queries; this is the authoritative multi-store control.
- Store-level metrics are not exposed by `/stores`; use dashboard/overview data where available or omit rather than invent.

### SchedulePage (`screens/schedule/SchedulePage.tsx`)
- Week picker (Mon–Sun) with prev/next; `GET /stores/:storeId/shifts?from&to`.
- Shift list grouped by date; show staff, time, status, conflictCodes; publish (`POST .../shifts/publish`), create/edit/delete shifts, batch create.
- Multi-step "generate schedule": `POST /stores/:storeId/schedule/generate` with demand rows → preview → save via batch; show unfilled/violations honestly.
- Staff tab: `GET/POST/PATCH/DELETE /stores/:storeId/staff`; show weeklyHours, certifications, availability; add/edit staff modal.
- Swaps: list `GET /stores/:storeId/swaps`, approve/reject (`POST /swaps/:id/decision`) with compliance blockers/reasons shown; confirm dialog.
- Time entries summary link/table (`GET /stores/:storeId/time-entries`) optional.
- No fake "0 conflict" claim: display real violation counts.

### ProcurementPage (`screens/procurement/ProcurementPage.tsx`)
Tabs: 库存 / 采购单 / 应付 / 供应商.
- SKUs CRUD; inventory count (`POST /inventory-counts`) with lines & variance result; alerts list.
- Forecast (`GET /procurement/forecast`) table with suggested reorder and expiry.
- Purchase orders: list/create/send/receive; receiving modal shows ordered vs received per line, creates receipt + payable; show variance.
- Payables list + pay selected (confirm).
- Suppliers CRUD.
- Use status pills and honest totals.

### CashPage + InsightsPage
Cash:
- Date picker; sales import (JSON rows and CSV upload via `POST .../sales/import-csv` with `text/csv` body or file text), sales table/totals.
- Reconciliation: create for date, channel breakdown, correct a channel variance, close day with counted cash; display 409 blockers from `error.details`.
- Expenses create/list/delete.
Insights:
- Date range; revenue/cost/labor/net/margin, cost structure (cogs from purchases? API dashboard gives expenses/labor; do not invent), daily trend, per-store table, alerts.
- If data is missing, say so (e.g. labor_missing alert); no fake numbers.
- CSV import for sales is on Cash page.

### PayrollPage + StaffPayrollPage
- PayrollPage: select period (month), create run (`POST /stores/:storeId/payroll/runs`), list runs (`GET .../payroll/runs?year`), detail lines, approve (owner), provisional-rate warning, tax summary (`GET .../tax/summary`) and reminder creation.
- StaffPayrollPage: current user's staff profile (`GET /me/staff`), payroll runs/list filtered by staff (API returns own line), show hours, gross, deductions, net, warnings; no approve controls.

### StaffShiftsPage / StaffClockPage / StaffTasksPage / StaffChatPage
- Shifts: `GET /stores/:storeId/shifts` (API returns own shifts for staff); week view; swap request form (`POST /swaps`) with shift + target staff (from `GET /stores/:storeId/staff`, API returns self only for staff — target staff list may be unavailable; allow the user to enter/select only if API permits, otherwise show "请让店长处理"; do not invent). Better: API staff list for staff returns self only, so swap targeting is blocked. Make the form use a target staff ID if the response includes staff; if not, show guidance and the request status list.
- Clock: `POST /timeclock/clock-in` / `clock-out` with storeId; show live clock, today's shift, anti-proxy text, own time entries.
- Tasks: `GET /stores/:storeId/tasks?status`, complete own task (`PATCH /tasks/:id/complete`).
- Chat: `GET /stores/:storeId/chat`, send message, notifications (`GET /notifications`, mark read); voice input optional (Web Speech) with fallback.

### SettingsPage
Tabs: 个人 / 团队 / 门店 / 集成 / 订阅.
- Profile update (`PATCH /auth/profile`, name/password), email verification state.
- Team: `GET /members`, invite (`POST /auth/invite`, owner/manager), update role/store (`PATCH /members/:id`, owner), remove (owner, confirm). Show email delivery status.
- Stores: link to `/stores` management or inline create/edit.
- Integrations: `GET /integrations`, Square connect link (`/integrations/square/connect?storeId=...`), sync button (from/to), status/errors; explain 503 unconfigured rather than failing silently.
- Billing: `GET /billing`, checkout (`POST /billing/checkout`), portal; display trial/pro; 503 config message.
- Logout.

## Verification

`cd /Users/bujin/Projects/boss-ai && npm run typecheck -w @bossai/web`. Do not start a dev server. If you need a shared change, report it instead of editing shared files.
