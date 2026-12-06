# 掌柜 AI（BossAI）

A multi-tenant, voice-first operations platform for independent restaurants and bubble-tea
shops in Alberta, Canada. Owners ask a question in plain Chinese or English; 掌柜 AI reads the
store's real data through audited tools, answers with concrete numbers, and prepares
confirmable actions for anything that touches money, schedules, or staff.

This repository is the production application — not a mock-up. It runs a Fastify API, Postgres
database, server-owned sessions, tenant-scoped authorization, real integrations, and a React
web client. AI responses come from the Anthropic API with server-side tool use; no results are
scripted.

## What it does

**Owner / manager**
- Dashboard: revenue, expenses, labor, net margin, daily trend, per-store comparison, alerts.
- Scheduling: weekly shifts, staff records, availability, certification and Alberta
  employment-standard checks, schedule generation, publishing, swap approvals, time entries.
- Inventory & procurement: SKU catalogue, physical counts with variances, low-stock and expiry
  alerts, demand forecasts, suppliers, purchase orders, receiving with variance, payables.
- Reconciliation: import POS / delivery-platform sales, compare expected vs received, classify
  platform fees vs recording errors, correct variances, close the day with counted cash.
- Insights: real revenue/cost/labor data with missing-data warnings, not invented numbers.
- Payroll & tax: run payroll from time entries or published shifts, CPP/EI/federal/Alberta tax
  estimates with versioned rates, CRA remittance reminders.
- Stores, team, roles, invitations, billing, integrations.

**Staff**
- My shifts, clock in/out, assigned tasks, store chat, own payroll line.

**AI assistant**
- Server-side Claude with tools scoped to the caller's organization and permitted stores.
- Read tools for business overview, stock, shifts, replacements, reconciliation, payables,
  payroll, tasks, chat.
- Every mutation is proposed first (`ai_proposals`, 30-minute expiry) and only executed after an
  explicit confirmation; execution is transactional and audit-logged.
- Daily per-user quota, route rate limits, 503 (not a fake answer) when the API key is absent.

## Architecture

```
apps/web        React 18 + Vite + TypeScript + Tailwind + TanStack Query
apps/api        Fastify 5 + Drizzle ORM + Postgres + Zod
packages/shared Money, contracts, scheduling, forecasting, reconciliation, payroll rules
```

- The API serves the built web client from `apps/web/dist` in production, so the app and API are
  same-origin and session cookies are first-party.
- Postgres is the system of record. Every business row carries `organization_id`; every
  store-scoped route validates access before reading or writing.
- Sessions are opaque random tokens stored as SHA-256 hashes in `sessions`; the cookie is
  `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- Passwords use Argon2id. Login lockout after repeated failures. Password reset revokes all
  sessions.
- Non-GET API requests require `x-requested-with: XMLHttpRequest`; Origin is checked against
  `APP_URL`. Provider webhooks use signature verification over the raw request body instead.
- Integration tokens are encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).
- All mutations write an `audit_logs` row; request IDs are returned on errors and logged.

## Quick start (local)

Prerequisites: Node 22+, npm 11+, Postgres 14+.

```bash
# 1. Install
npm install

# 2. Configure
cp .env.example .env
# generate secrets:
#   openssl rand -base64 48   -> SESSION_SECRET
#   openssl rand -base64 32   -> ENCRYPTION_KEY
# set DATABASE_URL to your Postgres database

# 3. Create the database (example)
createdb bossai_dev

# 4. Migrate
npm run db:migrate

# 5. Optional local owner bootstrap (no demo business data)
SEED_EMAIL=owner@example.com SEED_PASSWORD='ChangeMe-At-Least-12-Characters1' npm run db:seed

# 6. Run web + API
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:3100 (configurable via `PORT`; Vite proxies `/api`)

Register a new owner account in the UI, or use the seeded account. The first registration creates
the organization and its first store.

### Environment

See `.env.example`. Required in production: `DATABASE_URL`, `SESSION_SECRET` (32+ chars),
`ENCRYPTION_KEY` (base64 32 bytes), `APP_URL`, `COOKIE_SECURE=true`. Optional integrations are
enabled only when their credentials are present; endpoints return `503 NOT_CONFIGURED` otherwise.

## Tests

```bash
npm test              # shared business rules + API integration suite
npm run typecheck     # all workspaces
npm run build         # API bundle + web bundle
```

The API suite needs a Postgres database. It uses `TEST_DATABASE_URL` (default
`postgres://localhost:5432/bossai_test`) and runs migrations automatically. Tests cover tenant
isolation, RBAC, CSRF, auth flows, scheduling conflicts, procurement receiving, reconciliation,
payroll and overtime, store-timezone date attribution, Square payment sync (pagination, local-day
windows, failure state), data export and account/organization deletion, files, webhooks, and AI
proposal execution.

CI (GitHub Actions) starts Postgres 16, then runs typecheck, tests, and build.

## Production deployment

### Docker Compose

```bash
cp .env.production.example .env.production
# fill secrets and integration credentials
# POSTGRES_PASSWORD and DATABASE_URL must contain the same password
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

The container runs pending Drizzle migrations before starting the server. Uploads live in the
`bossai-uploads` volume; Postgres data in `bossai-db`. Put a TLS-terminating reverse proxy
(Caddy / nginx / a platform load balancer) in front and set `APP_URL` to the public HTTPS origin.
`TRUST_PROXY=true` is already set in the compose file.

### Operations

- Health: `GET /api/health`; readiness (DB): `GET /api/ready`.
- Migrations: `npm run db:migrate` (dev) / automatic in the container. Always back up before a
  schema-changing deploy.
- Backups: use `pg_dump` on a schedule and retain the uploads volume.
- Logs: structured JSON via Pino; set `LOG_LEVEL`. Request IDs are included in error responses.
- Uploads: local disk by default (`UPLOAD_DIR`); mount a persistent volume. For multi-instance
  deployments, replace the storage adapter with S3-compatible object storage.

## Integrations

| Integration | What works now | Credentials |
|---|---|---|
| Anthropic | AI assistant, tool use, proposals | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (default `claude-opus-5-5`) |
| Square | OAuth connect, payment sync → daily sales in the store's local day, webhook signature verification | `SQUARE_CLIENT_ID`, `SQUARE_CLIENT_SECRET`, `SQUARE_ENVIRONMENT`, `SQUARE_WEBHOOK_SIGNATURE_KEY` |
| Stripe | Checkout + billing portal, subscription webhooks, plan state | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_MONTHLY`, `STRIPE_PRICE_ID_ANNUAL` |
| Resend | Verification, password reset, invitations | `RESEND_API_KEY`, `EMAIL_FROM` |
| CSV | Import POS / delivery-platform settlements manually | no credentials |

Square OAuth redirect URI to register:
`${APP_URL}/api/v1/integrations/square/callback`.
Stripe webhook endpoint: `${APP_URL}/api/v1/integrations/stripe/webhook`.

Before production, run the live sandbox pass in
[`docs/INTEGRATION-SANDBOX.md`](docs/INTEGRATION-SANDBOX.md). Automated tests stub the provider
network and verify the request/response contract; they do not prove the OAuth redirect, sandbox
credentials, or provider-side webhook delivery.

Uber Eats / SkipTheDishes / DoorDash do not offer open public APIs without partner agreements;
the product supports CSV/manual settlement import and the `daily_sales` model so a partner
connector can be added without changing the product surface.

## Business rules and boundaries

- **Scheduling**: Alberta defaults are 8h daily / 44h weekly overtime thresholds, 8h rest between
  shifts, food-handler certification, and a 60h weekly safety cap. Every store can override its
  rules. This is operational tooling, not legal advice.
- **Payroll/tax**: CPP, EI, federal and Alberta brackets are versioned in
  `packages/shared/src/payroll.ts`. Hourly pay applies Alberta overtime at 1.5× for hours over
  each store's daily/weekly thresholds (defaults 8h/day, 44h/week), using the greater of the two
  per Monday–Sunday work week. The app flags provisional rate years and per-line warnings. It
  does **not** file with CRA and must not be treated as a payroll service of record.
- **AI**: read tools are tenant-scoped; write actions are proposals. The assistant cannot execute
  a mutation without a confirmation endpoint call. No data leaves the server except the model
  request to Anthropic.
- **Receipt OCR**: not implemented yet; receiving supports manual/API entry and file attachment.
  A vision-based extraction endpoint can be layered onto the existing `files` table.
- **Accounting**: cost/margin uses recorded sales, expenses, and payroll runs. Missing labor or
  expense data is surfaced as an alert rather than being estimated silently.
- **Privacy**: owners and staff can self-serve export their data and delete an account; owners
  can delete the organization, which cancels Stripe and removes uploaded files. Payroll, tax, and
  employment records are retained as required by law and detached from the deleted login. See
  [`docs/PRIVACY.md`](docs/PRIVACY.md) for the data inventory, retention schedule, subprocessors,
  and the open items that require legal review before production.

## Repository layout

```
apps/api/src
  auth/            sessions, Argon2id, CSRF, auth routes, tokens
  db/              Drizzle schema, client
  modules/         orgs, staff, schedule, timeclock, inventory, suppliers, procurement,
                   sales, reconciliation, expenses, insights, tasks, chat, payroll,
                   files, integrations, billing, assistant
  services/        email, audit, assistant tools, Square, Stripe
  lib/             errors, crypto, dates, logger, config
apps/web/src
  auth/            session hooks
  components/      app shell, assistant drawer, design system
  screens/         auth, dashboard, schedule, procurement, cash, insights, payroll,
                   stores, settings, staff
packages/shared    contracts, money, scheduling, forecast, reconciliation, payroll
apps/api/drizzle   generated SQL migrations (committed) + Drizzle journal
```

## Known limitations / next steps

- Delivery-platform APIs require partner credentials; only CSV/manual import is available now.
- No receipt OCR yet; no direct CRA filing; payroll is an estimate with versioned rates.
- Tax reminders are stored and shown in-app; there is no background worker sending scheduled
  email/SMS digests yet. Add a job runner before relying on reminders for compliance.
- Payroll applies Alberta overtime premiums, but it does not calculate statutory holiday pay,
  vacation pay, or general holiday premiums. Time entries that span local midnight are split by
  business day for overtime. Weekly overtime is calculated from hours inside the pay period, so
  align periods to Monday–Sunday weeks (or review the edges) when a period splits a work week.
  Confirm the result with an accountant before remitting.
- Email delivery is disabled (logged) unless Resend is configured; production should configure it
  so verification and invitations are delivered.
- Authentication is email + password with server sessions. Self-serve data export and
  account/organization deletion are implemented. MFA/SSO are not. A privacy review against
  PIPEDA/Alberta PIPA is still required before onboarding real customer data, and self-serve
  deletion does not purge existing backups — see `docs/PRIVACY.md`.
- Square and Stripe network flows are covered by stubbed contract tests but were not exercised
  against live sandbox credentials in this repository; run the pass in
  `docs/INTEGRATION-SANDBOX.md` before production.
- Single-region deployment; uploads are local disk. For horizontal scaling, move uploads to
  object storage and run multiple app replicas behind a shared Postgres. The in-memory rate
  limiter should then move to a shared store.
- No automated browser E2E suite in CI yet; API integration tests and production builds are
  automated. Add Playwright coverage for the critical money/schedule flows before scaling the team.
