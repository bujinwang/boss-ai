# Privacy and data-retention notes

**Status: operational draft. Not legal advice.** Have an Alberta privacy lawyer review this,
the public privacy policy, and the subprocessor agreements before onboarding real customer data.
PIPEDA applies to commercial activity in Canada; Alberta's *Personal Information Protection Act*
(PIPA) may also apply to the operator and to restaurant employers.

## Roles

- The **restaurant organization (owner)** is the controller of its business records and of the
  personal information it enters about staff (names, wages, certifications, availability).
- **掌柜 AI (the platform operator)** is the controller of account credentials and billing data,
  and a **processor** of the organization's business and employment data.
- **Staff members** use the same service; their login is a platform account, while their
  employment record belongs to the organization.

This distinction is why account deletion detaches a login from the employment record instead of
erasing payroll history.

## Data inventory

| Data | Where | Purpose | Retention |
|---|---|---|---|
| Name, email, password hash, email-verification state, login lockout | `users`, `sessions`, `auth_tokens` | Authentication, security | Account lifetime; deleted/revoked on account deletion |
| Organization name, plan, trial, Stripe customer/subscription IDs | `organizations` | Billing and service delivery | Organization lifetime; deleted with organization |
| Store name, address, city, province, postal code, timezone | `stores` | Operations, tax, scheduling | Organization lifetime |
| Membership role and store assignment | `memberships` | Authorization | Deleted with account or organization |
| Staff name, position, certifications, availability, hourly wage, minor flag | `staff`, `staff_stores` | Scheduling and payroll | Employment/business records: **at least 6 years** for payroll/tax support; login link removed when the user account is deleted |
| Shifts, swaps, time entries | `shifts`, `shift_swap_requests`, `time_entries` | Scheduling and payroll input | At least 6 years when needed for payroll/tax |
| Payroll runs and lines (hours, gross, deductions, net) | `payroll_runs`, `payroll_lines` | Payroll estimation and remittance support | **At least 6 years** (CRA record-keeping expectation); do not delete on employee account deletion |
| Sales, settlements, reconciliations, expenses, payables, inventory, purchase orders | `daily_sales`, `reconciliations`, `expenses`, `payables`, `skus`, `inventory_counts`, `purchase_orders`, `goods_receipts`, suppliers | Bookkeeping and operations | **At least 6 years** (Income Tax Act books and records) |
| Chat messages (sender name, body, optional audio file) | `chat_messages` | Store operations communication | Organization lifetime; sender login unlinked on account deletion |
| AI threads, messages, proposals, tool calls | `ai_threads`, `ai_messages`, `ai_proposals` | Assistant history and confirmed actions | Account/organization lifetime; deleted with account or organization |
| Uploaded images/PDFs and metadata | `files` + `UPLOAD_DIR` | Receipts, attachments, photos | Organization lifetime; blobs and rows removed on org deletion |
| Integration OAuth tokens (encrypted) and connection metadata | `integrations` | Square payment sync | Organization lifetime; tokens are never exported |
| Audit logs (action, actor, entity, IP, request ID, metadata) | `audit_logs` | Security, accountability, debugging | Organization lifetime; a minimal non-org deletion record (org UUID, actor, timestamp) survives organization deletion |
| Notifications | `notifications` | In-app alerts | Account lifetime |
| Tax reminders | `tax_reminders` | Remittance tracking | Organization lifetime |

Backups are not covered by the self-serve deletion endpoints. Define a backup retention window
and a purge procedure before promising customers immediate erasure; record it in the privacy
policy.

## Subprocessors and data flows

| Provider | Data | Notes |
|---|---|---|
| Anthropic | AI prompts, tool results derived from business data, assistant replies | The server sends only what a request needs; no customer data is used for training by default under the commercial terms. Confirm the current terms. |
| Square | OAuth tokens, payment data, location/payment reads | Only when the organization connects Square. |
| Stripe | Billing identifiers, subscription state, checkout/portal sessions | Card data is handled by Stripe, not stored by the app. |
| Resend | Email address, name, tokenized links | Verification, password reset, invitations. |
| Hosting/database/object storage | All application data and uploads | Choose a region and disclose cross-border transfers. |

Confirm data-residency and cross-border transfer language for Anthropic and hosting before
publishing the customer-facing privacy policy.

## Subject access and deletion (implemented)

All endpoints require an authenticated session and the CSRF header used by the web client.

- `GET /api/v1/me/export` — the caller downloads their account, memberships, staff profiles,
  shifts, time entries, swaps, payroll lines, chat messages, AI threads/messages, notifications,
  and audit entries. Password hashes, sessions, and one-time tokens are excluded.
- `GET /api/v1/organization/export` — owner only. Downloads all organization business tables and
  file metadata. Integration tokens are excluded; file binaries are not embedded.
- `DELETE /api/v1/me` — body `{ password, confirmation: "DELETE" }`. Deletes the login, sessions,
  memberships, AI threads, and notifications; detaches the login from staff/employment records.
  Blocks while the caller is the sole owner of any organization.
- `DELETE /api/v1/organization` — owner only, body `{ password, confirmation: <exact org name> }`.
  Cancels the Stripe subscription (aborts if cancellation fails), deletes the organization and
  all cascading business data, and removes uploaded file blobs. Members' user accounts remain.

Staff can perform their own export/deletion in **Settings → 数据**. Owners additionally see the
organization export and deletion controls.

## Retention exceptions to document in the customer policy

Deletion is not absolute where the law requires retention, for example:

- Payroll, tax, and employment records (CRA / Alberta Employment Standards).
- Records needed to establish, exercise, or defend legal claims.
- Security/audit records needed for fraud prevention and accountability.
- Backup copies until the backup rotation expires.

## Security controls in the application

- Argon2id password hashing; opaque server-side sessions stored as SHA-256 hashes; HttpOnly,
  SameSite=Lax cookies and `Secure` in production.
- Tenant-scoped authorization on every store-scoped route; CSRF header + Origin checks.
- AES-256-GCM encryption for integration tokens at rest.
- Structured audit logging for mutations; request IDs on errors.
- Per-route rate limits; upload type/size restrictions and path-traversal checks.
- TLS is terminated at the reverse proxy; set `APP_URL` to the HTTPS origin and enable
  `TRUST_PROXY`.

## Open items before production

1. Legal review of this draft, the public privacy policy, and consent language for staff.
2. Confirm whether the operator or each restaurant is the controller for staff data, and sign
   data-processing terms with restaurant customers.
3. Subprocessor list, data-residency disclosure, and security-questionnaire answers.
4. Backup retention and deletion propagation (self-serve deletion does not purge backups).
5. MFA/SSO, admin break-glass access, and access-review procedure.
6. Incident-response runbook: containment, RROSH assessment, OPC/individual notification,
   and breach log.
7. Email delivery (Resend) configured so verification, invitations, and deletion confirmations
   actually arrive.
8. Consider a data-retention job that purges stale AI threads, notifications, and expired
   sessions/tokens.
