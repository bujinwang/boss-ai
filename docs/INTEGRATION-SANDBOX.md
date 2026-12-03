# Live sandbox verification (Square + Stripe)

Automated tests exercise the provider request/response contracts with a stubbed network:
`apps/api/src/test/integrations.test.ts` covers Square pagination, the store-local query
window, local-day attribution, fees, and failure state; `billing.test.ts` covers Stripe
signature verification and plan updates. Neither replaces a live sandbox pass: credentials,
OAuth redirects, provider-side sandbox behavior, and real webhooks can only be verified against
the providers.

Run this checklist before pointing the app at a production merchant/account.

## Prerequisites

- A publicly reachable HTTPS origin for `APP_URL` (a tunnel such as
  `cloudflared tunnel --url http://localhost:3100` or ngrok is fine for the pass). The redirect
  URI and webhook URL are derived from `APP_URL`, so they must match what is registered.
- Square **Sandbox** application credentials (not production).
- Stripe **test mode** secret key, test price IDs, and a webhook signing secret.
- A throwaway organization + store in the app (do not run this against real operator data).

```bash
# .env (or .env.production) for the pass
APP_URL=https://your-tunnel.example          # must be exact and https
SQUARE_ENVIRONMENT=sandbox
SQUARE_CLIENT_ID=...
SQUARE_CLIENT_SECRET=...
SQUARE_WEBHOOK_SIGNATURE_KEY=...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID_MONTHLY=price_...            # test-mode price
STRIPE_PRICE_ID_ANNUAL=price_...             # test-mode price
```

## Square sandbox

1. In the Square Developer dashboard, open the sandbox application and register the redirect
   URI exactly: `${APP_URL}/api/v1/integrations/square/callback`.
2. Register the webhook notification URL: `${APP_URL}/api/v1/integrations/square/webhook`, and
   copy its signature key into `SQUARE_WEBHOOK_SIGNATURE_KEY`. Restart the API after env changes.
3. Sign in as the test owner, open **Settings → Integrations**, and connect the store to Square.
   Confirm the browser lands on `.../settings?tab=integrations&square=connected` and the
   integration row shows `connected`.
4. Create two sandbox payments in the Square dashboard:
   - one at **23:30 local time** in the store's timezone (e.g. America/Edmonton), and
   - one at **00:30 local time** the next day.
5. Sync the first local day (`Settings → Integrations → Sync`, or
   `POST /api/v1/integrations/square/sync` with `{ storeId, from, to }` for that one date).
   Verify in `daily_sales`:
   - the 23:30 payment is stored under the **first** local date, not the next UTC date;
   - the 00:30 payment is not pulled into that day's window;
   - card payments use `pos_card`, cash uses `pos_cash`, and fees match Square's
     `processing_fee`.
6. Re-run the same sync: the import must be idempotent (`daily_sales.source = 'square'` plus
   `external_id` is unique per store).
7. Failure path: temporarily break the stored access token (or point
   `SQUARE_ENVIRONMENT=production` with sandbox credentials), run sync, and confirm the
   integration flips to `status = error` with `lastError`, and the API returns a non-2xx.

## Stripe test mode

1. Start the webhook forwarder against the local API:

   ```bash
   stripe listen --forward-to localhost:3100/api/v1/integrations/stripe/webhook
   ```

   Put the CLI's `whsec_...` into `STRIPE_WEBHOOK_SECRET` and restart the API. If using the public
   tunnel instead, register `${APP_URL}/api/v1/integrations/stripe/webhook` in the Stripe
   dashboard.
2. Open **Settings → Billing**, start a monthly checkout, and pay with test card
   `4242 4242 4242 4242`. Confirm the app redirects back and the organization becomes
   `plan = pro`, `subscriptionStatus = active`.
3. Open the billing portal, cancel the subscription, and confirm the webhook moves the
   organization to `suspended` per the status mapping in
   `apps/api/src/services/stripe-billing.ts`.
4. Send a request with a bad `stripe-signature` and confirm a `400 BAD_REQUEST` (covered by
   automated tests, but repeat once end-to-end).

## What to record

- Date/time of the pass, provider mode (Square sandbox / Stripe test), and app commit.
- Screenshots or row dumps for: OAuth callback, the two `daily_sales` rows, integration status,
  checkout success, and the plan change.
- Any provider quirk found, with the request ID from the API error response.

## Not covered by this pass

- Production credentials, live payouts, and real customer data.
- Delivery-platform APIs (Uber Eats / SkipTheDishes / DoorDash) — no public partner API; CSV
  import only.
- Refund/chargeback ingestion; the payments sync is read-only.
