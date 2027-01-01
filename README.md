# onepe_be

Backend for a wallet, payments and mobile-recharge app (Paytm / PhonePe class). One NestJS application (Fastify, TypeORM, PostgreSQL, Redis, BullMQ). Backend only; the consumer app is [../onepe_fe_v2](../onepe_fe_v2) and the admin CMS app is [../onepe_admin](../onepe_admin).

> **Keep this file current.** When you add, change or remove a feature, update the matching section in the same change (endpoint tables, status values, the feature-status table, known gaps). Conventions and engineering rules live in `CLAUDE.md` and `.claude/rules/`, not here.

## Contents

- [Getting started](#getting-started)
- [Feature status](#feature-status)
- [Tech stack](#tech-stack)
- [Application structure](#application-structure)
- [API overview](#api-overview)
- [Core flows](#core-flows)
- [Data model](#data-model)
- [Integrations](#integrations)
- [Known gaps](#known-gaps)

## Getting started

Setup and run steps are kept in one place so they don't drift:

- **Commands** (infra with Docker, dev server, build, lint, tests, migrations): the Commands section of [CLAUDE.md](CLAUDE.md#commands).
- **Environment variables:** copy [example.env](example.env) to `.env` and fill it in. Never commit the real `.env`.
- **Conventions and engineering rules:** [CLAUDE.md](CLAUDE.md) and [.claude/rules/](.claude/rules/).
- **Deeper docs:** [docs/notifications.md](docs/notifications.md), [docs/banners.md](docs/banners.md), [docs/database-migrations.md](docs/database-migrations.md).
- **MVP status and plan:** [../docs/mvp-readiness-audit-2026-12-22.md](../docs/mvp-readiness-audit-2026-12-22.md), [../docs/mvp-todo-milestones.md](../docs/mvp-todo-milestones.md). The feature-status table below predates that audit; where they disagree, the audit is current.

### Local setup (verified 2026-12-22)

1. `corepack enable && yarn install`
2. Infra: `docker compose up -d postgres redis`. The project database is **`onepe_dev` inside the `onpe_postgres` container** (postgres:15, user `postgres` / `root`).
   **Port conflict to check first:** a native PostgreSQL install also listens on `5432`, and `localhost:5432` then reaches it instead of the container. On Windows, stop it and set it to manual start (run an elevated PowerShell: `Stop-Service postgresql-x64-<ver>; Set-Service postgresql-x64-<ver> -StartupType Manual`). Check with `docker exec onpe_postgres psql -U postgres -c "select version()"`, and compare it with what your client reports for `localhost:5432`.
3. Database: `yarn migration:run` (run from the upper-case `R:\` path on Windows). On an empty database it builds the full schema and seeds operator circles plus 7 Jio / Madhya Pradesh demo plans (verified 2026-12-23, M2). Details and how to reset: [docs/m2-schema-and-seed.md](../docs/m2-schema-and-seed.md).
4. Env: copy [example.env](example.env) to `.env`. Required to boot: `POSTGRES_*`, `REDIS_HOST`/`REDIS_PORT`, `JWT_SECRET` and `JWT_REFRESH_SECRET`. Since Phase B also `CMS_JWT_SECRET` (32+ characters, different from `JWT_SECRET`) and `CMS_TOTP_KEY` (32 random bytes, base64); see example.env for the commands that generate them. Set `NODE_ENV=development` explicitly: unset means `production`, which auto-runs migrations on boot.
5. Run: `yarn start:dev`, then check `GET http://localhost:4000/health` → `{"status":"ok"}` (`PORT=4000` in example.env).
6. Dev login: OTP `123456`, only with `OTP_DEV_BYPASS=true` and `NODE_ENV=development` (M7). Demo top-ups: `PAYMENTS_DEMO_ENABLED=true`, `DEMO_WEBHOOK_SECRET`, `PAYMENTS_DEFAULT_GATEWAY=demo` (M5).
7. First CMS admin: `yarn cms:create-admin` (prompts for email, name and password; TOTP is set up at the first sign-in). Then run the admin app: [../onepe_admin/README.md](../onepe_admin/README.md).

Frontend: see [`../onepe_fe_v2/example.env`](../onepe_fe_v2/example.env) (copy to `.env.local`) and run `npm run dev` (port 3000).

**Full demo walkthrough (setup → journey → DB checks):** [docs/demo-runbook.md](../docs/demo-runbook.md).

## Feature status

| Area | Status | Notes |
|---|---|---|
| Phone OTP login, sessions, refresh, logout | Working for dev/demo | Codes go out by SMS through Twilio once `TWILIO_*` is set (not tried with a real account yet). Fixed code only with `OTP_DEV_BYPASS` in dev/test |
| User profile and preferences (saved contacts, notification prefs, theme, language) | Working | |
| Wallet (balance, history) | Working | Integer paise, pessimistic row locks. Postgres refuses a negative balance |
| Wallet top-up via payment gateway | Working | Default gateway, on/off and limits set in the CMS (`payment_gateways`, Phase C); demo gateway for local demos (M5); Cashfree and Razorpay adapters exist but are untested without keys |
| Mobile recharge (initiate, status, operator detection) | Working with the demo provider only | No real recharge provider yet. The demo one exists only in dev/test, so production refuses recharges before holding money. Repeats are safe, and a changed price is refused: [docs/m14-launch-safety.md](../docs/m14-launch-safety.md) |
| Service orders (history, provider stats) | Working | |
| Mobile plans catalogue | Working | Refreshed from the plans API every day at 02:00 IST when `PLANS_API_URL` is set: one call per operator and circle |
| Banners, service catalogue, search | Working | Edited from the CMS only (`/cms/*`); the app reads them |
| Back office: customers, transactions, ledger (BO1) | Working | Read-only money views, CSV export, suspend and sign-out from the CMS. [docs/bo1-customers-transactions-ledger.md](../docs/bo1-customers-transactions-ledger.md) |
| Back office: daily bank check (BO4) | Working | Staff type the company account's closing balance per IST day; compared with owed to users plus gateway money not paid in yet (per-gateway settlement days); a shortfall needs an explanation and alerts the owner; a checked day's report is locked; noon reminder. [docs/bo4-daily-bank-check.md](../docs/bo4-daily-bank-check.md) |
| Back office: money actions, work queues, owner alerts (BO3) | Working | Force-settle a stuck recharge only with a second admin's approval (one transaction, moves money once); pending-recharge queue with "check status now"; flagged top-up review; owner alerts. Manual wallet credit/debit parked. [docs/bo3-money-actions-alerts.md](../docs/bo3-money-actions-alerts.md) |
| Back office: dashboard and daily report (BO2) | Working | Live figures, 30-day trends, warnings; each IST day frozen in `daily_money_snapshots` by an hourly job. [docs/bo2-dashboard-daily-report.md](../docs/bo2-dashboard-daily-report.md) |
| Gateway and recharge provider settings (Phase C) | Working | Edited in the CMS; secrets stay in env. [docs/phase-c-payment-config.md](../docs/phase-c-payment-config.md) |
| Admin CMS (Phase B) | Working | Email + password + mandatory TOTP, roles, insert-only audit log, `onepe_admin` app. [docs/phase-b-cms.md](../docs/phase-b-cms.md) |
| Notifications (push, in-app, email, SMS channels) | Partly in use | The notifications page lists top-up, recharge and bill results. Push is queued for login alerts, new-device logins, wallet credited, payment failed or refunded, not for recharges or bills |
| Invites and scratch cards | Working | ₹5 for the inviter after a friend's first payment; a card for the first recharge and first top-up; expiry, yearly limit and one reward per phone. [docs/m16-rewards-account.md](../docs/m16-rewards-account.md) |
| Company rewards account | Working | Pays every reward. **Starts at ₹0: no rewards are given until an admin adds money and a second one approves.** [docs/m16-rewards-account.md](../docs/m16-rewards-account.md) |
| Bill payments (DTH, FASTag, electricity, water, gas, credit card, insurance, education) | Working on the demo provider | Billers, 15-minute bill quotes and payment from the wallet. No real provider yet. [docs/m15-services-rewards.md](../docs/m15-services-rewards.md) |
| Top-up reconciliation | Working | A job asks the gateway about top-ups with no result |
| Refunds, double-entry ledger | Not started | |

## Tech stack

- Node.js, TypeScript, NestJS 11 on Fastify 5; single deployable app, each process serves HTTP and the notification queue worker. Runs as one process (`yarn start:prod`) or a pm2 cluster of 4 (`yarn start:cluster`)
- PostgreSQL 15 (source of truth) with TypeORM 0.3
- Redis 7: cache, locks (Redlock), BullMQ queue; read-only for sessions created before Phase A
- Payments: Razorpay and Cashfree. Push: Firebase Cloud Messaging
- Validation: class-validator DTOs; errors are `{ code: 2007, message, errors }` with HTTP 422. API docs: Swagger decorators are present on some controllers

## Application structure

```
src/main.ts, app.module.ts   bootstrap and the single root module
src/controllers/             HTTP controllers (thin; they delegate to modules)
src/modules/<domain>/        feature modules
src/config/<area>/           environment to typed config classes
src/shared/                  enums, errors, guards, decorators, pipes, validators, interceptors, helpers
```

| Module | Responsibility |
|---|---|
| `auth`, `jwt`, `session` | OTP login, 15-minute access JWTs, rotating opaque refresh tokens, Postgres sessions (`user_sessions`) per user and device |
| `users` | Profile and user preferences (saved contacts, notification toggles) |
| `wallet`, `transactions` | Wallet balance, holds, credits, ledger, transaction records |
| `payments` | Gateway adapters (Cashfree, Razorpay), top-up orders, webhook handling |
| `services/mobile-recharge` | Recharge initiation and operator detection |
| `services/bills` | Biller list, bill quotes, bill payment |
| `rewards` | Invites, scratch cards, campaigns and prizes, staff refusals, reports and the nightly proof |
| `reward-account` | The company money that pays for rewards. The only code that may credit reward money |
| `service-order` | Order lifecycle, async processing, scheduler, provider stats |
| `provider` | Recharge provider adapters and selection (demo provider only, dev/test) |
| `mobile-plans` | Plan catalogue and the daily sync from the plans API |
| `sms` | Sends login codes (Twilio) |
| `notification` | Push, email, SMS and in-app delivery through a BullMQ queue |
| `banners`, `app-services`, `search` | Home-screen banners, service catalogue, search items |
| `cms` | Admin accounts (`cms_users`), sign-in with TOTP, CMS sessions, `CmsAuthGuard` + `@CmsRoles`, audit log. Shares nothing with customer auth |
| `cache`, `local-cache`, `redlock`, `monitoring`, `app-logger`, `database` | Infrastructure |

## API overview

A global guard (`AuthContextGuard`) reads the access token, checks its session is live in Postgres (not revoked or expired) and sets the user, but it never rejects a request. A route is only protected when its controller applies `AuthGuard` together with `@IsAuthenticated(true)`. Several routes lack that and are open (see Known gaps), so the Access column below is what the code does today, not what is intended.

**Auth** (`/auth`)

| Route | Access | Purpose |
|---|---|---|
| `POST /auth/request-otp` | Public | Create an OTP for a phone number (creating the user if new) and send it by SMS |
| `POST /auth/verify-mobile-otp` | Public | Verify the OTP; returns an access token. Web: refresh token in an httpOnly cookie. Native (`X-Client-Platform: android\|ios`): refresh token in the body |
| `POST /auth/refresh` | Cookie (web) / body (native) | Rotate: new access token and new refresh token; the old one stops working |
| `POST /auth/logout` | Auth | End this session |
| `POST /auth/logout-all` | Auth | End every session of the user |
| `GET /auth/sessions` | Auth | The user's signed-in devices |
| `DELETE /auth/sessions/:id` | Auth | Sign out one of the user's devices |

**User** (`/user`, auth)

| Route | Purpose |
|---|---|
| `GET /user/profile` | Current user profile |
| `GET`, `PATCH /user/preference` | Read and update preferences (language, currency, theme, notification toggles) |
| `POST /user/preference/contacts` | Add a saved contact |
| `PATCH`, `DELETE /user/preference/contacts/:phone` | Update or remove a saved contact |
| `GET /user/preference/contacts/due` | Saved contacts whose recharge is due |

**Wallet** (`/wallet`, auth)

| Route | Purpose |
|---|---|
| `GET /wallet/balance` | Current balance |
| `POST /wallet/trasaction-history` | Paginated transactions (the route name is misspelled in the code; clients depend on it) |
| `POST /wallet/topup-history` | Paginated top-ups |
| `POST /wallet/topup-initiate` | Create a gateway order for a top-up (amount 1 to 50,000 INR). Needs `clientRequestId`; a repeat returns the same order |

**Recharge and orders** (auth)

| Route | Purpose |
|---|---|
| `POST /services/mobile-recharge/initiate` | Place a recharge: holds the amount in the wallet and creates a service order. Needs `clientRequestId` and `expectedAmount` (rupees); 409 with `currentAmount` when the price changed |
| `GET /services/mobile-recharge/status/:orderId` | Order status |
| `GET /services/mobile-recharge/operator?number=` | Detect operator for a mobile number |
| `GET /bills/billers?service=` | Companies of a service |
| `POST /bills/fetch` | Get a bill (`service`, `billerId`, `inputs`); returns a quote valid for 15 minutes |
| `POST /bills/pay` | Pay a quote (`quoteId`, `amount` in rupees, `clientRequestId`) |
| `GET /service-orders`, `GET /service-orders/:orderId` | Order history and detail |
| `GET /plans`, `GET /plans/categories` | Mobile plans and plan categories |

**Notifications** (auth)

| Route | Purpose |
|---|---|
| `GET /notifications` | Payment results, newest first (`page`, `limit`) |
| `GET /notifications/unread-count` | How many are unread |
| `POST /notifications/read` | Mark `upToId` and all older ones as read; returns the unread count |

**Rewards and invites** (auth)

| Route | Purpose |
|---|---|
| `GET /rewards`, `POST /rewards/:id/scratch` | Scratch cards and the rules; a coupon's code is sent only after scratching. 409 with code 19003 for an expired card |
| `GET /invites/me`, `POST /invites/claim` | Own code, friends and where each reward stands; use a friend's code |

**Catalogue and content** (`/banners`, `/app-services`, `/search`, public reads)

- Banners: list (`?isActive=true&position=top` for the app), active list, get one, impression and click tracking
- App services: active list, get by slug
- Search: query search items

Writes to these moved to the CMS in Phase B.

**CMS** (`/cms`, admin app only). Every route except sign-in needs a CMS access token (`aud: cms`, signed with `CMS_JWT_SECRET`); customer tokens are refused, and CMS tokens are refused on customer routes. Every write is recorded in `cms_audit_log` in the same transaction.

| Route | Roles | Purpose |
|---|---|---|
| `POST /cms/auth/login` | Public, rate-limited | Email + password; returns a 5-minute challenge and whether TOTP enrolment is needed |
| `POST /cms/auth/totp/enrol` | Challenge | First sign-in: TOTP secret and `otpauth://` URI for the QR code |
| `POST /cms/auth/totp/verify` | Challenge | 6-digit code; starts the session (`cmsRefreshToken` httpOnly cookie, path `/cms/auth`) and returns a 15-minute access token |
| `POST /cms/auth/refresh` | Cookie | Rotates the refresh cookie; returns a new access token |
| `POST /cms/auth/logout`, `GET /cms/auth/me` | Any CMS role | End this session; current admin |
| `GET /cms/banners`, `GET /cms/banners/stats`, `GET /cms/banners/:id` | Any | List (with inactive), totals per position, one banner |
| `POST /cms/banners`, `PATCH`, `DELETE /cms/banners/:id` | super_admin, admin, editor | Create, edit, delete |
| `GET /cms/app-services` | Any | All services, active or not |
| `POST /cms/app-services`, `POST /cms/app-services/bulk`, `PATCH /cms/app-services/:id` | super_admin, admin, editor | Create, import many, edit (including switching off) |
| `GET /cms/billers`, `PATCH /cms/billers/:id` | Any; super_admin, admin, editor | Companies from the bill provider; switch one on or off |
| `GET /cms/rewards` | Any | Campaigns, budgets, prizes and what was given |
| `PATCH /cms/rewards/campaigns/:trigger`, `POST …/:trigger/prizes`, `PATCH /cms/rewards/prizes/:id` | super_admin | Reward settings and prizes |
| `POST /cms/rewards/prizes/:id/codes` | super_admin, admin | Add coupon codes |
| `GET /cms/reward-account`, `GET /cms/reward-account/entries?page=` | Any | The rewards account's balance, and every movement |
| `POST /cms/rewards/invites/:id/refuse`, `POST /cms/rewards/cards/:id/refuse` | super_admin, admin | Refuse a reward that isn't paid yet, with a reason. Audited, owner alerted |
| `GET /cms/customers/:id/rewards` | Any | A customer's rewards, and this year's total against the limit |
| `GET /cms/reports/rewards?from=&to=&trigger=` | Any | Paid, expired, cost per new customer and top receivers |
| `GET /cms/reports/rewards/export` | super_admin, admin | The same rewards as CSV. Audited |
| `PATCH /cms/reward-account` | super_admin | The low balance warning and the yearly limit per customer. Adding or taking out money goes through `/cms/money-actions` |
| `GET /cms/search-items` | Any | All search items |
| `POST /cms/search-items`, `PATCH`, `DELETE /cms/search-items/:id` | super_admin, admin, editor | Create, edit, delete |
| `GET /cms/provider-stats` | Any | Recharge provider success rates |
| `GET /cms/payment-gateways` | Any | Gateways, whether each can run and why not, settings, and the settings structure |
| `PATCH /cms/payment-gateways/:name`, `POST /cms/payment-gateways/:name/make-default` | super_admin, admin | On/off (successor needed when switching off the default), name, order; make default |
| `POST /cms/payment-gateways/:name/config/validate`, `PUT /cms/payment-gateways/:name/config` | super_admin, admin | Check or save a gateway's settings (limits, Cashfree payment methods) |
| `GET /cms/search?q=` | Any | Exact search by phone or any money reference |
| `GET /cms/customers`, `GET /cms/customers/:id` | Any | Customers (keyset pages) and one customer's wallet, ledger, transactions, devices, staff actions |
| `POST /cms/customers/:id/suspend`, `/unsuspend`, `/revoke-sessions` | super_admin, admin | Account actions with a reason; audited |
| `GET /cms/transactions`, `GET /cms/transactions/topup/:id`, `GET /cms/transactions/recharge/:id` | Any | Top-ups and recharges in one list (paise), with detail |
| `GET /cms/ledger` | Any | Wallet ledger across wallets |
| `GET /cms/transactions/export`, `GET /cms/ledger/export` | super_admin, admin | CSV, up to 50,000 rows; audited |
| `GET /cms/dashboard` | Any | Today live vs yesterday and the 7-day average, 30-day series, gateway/operator split, pending work, warnings (cached 60 s) |
| `GET /cms/reports/daily?date=` | Any | One IST day: frozen snapshot, or live for today |
| `POST /cms/reports/daily/:date/rebuild` | super_admin | Recompute a past day's figures (keeps "owed to users"); audited |
| `GET /cms/money-actions`, `GET /cms/money-actions/:id` | Any | Manual money-action requests (filter by status, mine, recharge) |
| `POST /cms/money-actions`, `POST /cms/money-actions/:id/approve\|reject\|cancel` | super_admin, admin | Ask to force a recharge SUCCESS/FAILED, or to add money to or take it out of the rewards account; a different admin approves (runs it) or rejects; the maker withdraws. Audited, owner alerted |
| `GET /cms/recharges/pending`, `POST /cms/recharges/:id/check-status` | Any; check: super_admin, admin | Open recharges oldest first; ask the provider now (settles only on a definite answer) |
| `GET /cms/topups/flagged`, `POST /cms/topups/:id/review` | Any; review: super_admin, admin | Flagged top-ups; mark reviewed with a note (no money moves) |
| `GET /cms/plan-price-alerts?state=`, `/count`; `POST /:id/review`, `/:id/plan-visibility`, `/:id/refresh-plans` | Any; acting: super_admin, admin | Recharges refused because the plan's price had changed; stop or restart selling the plan, refresh its operator's plans |
| `GET /cms/bank-checks/day?date=`, `GET /cms/bank-checks/history` | super_admin, admin | A day's owed figure, rewards account, gateway-money estimate and recorded check; the last 30 days |
| `POST /cms/bank-checks`, `PATCH /cms/bank-checks/:date` | super_admin, admin; correcting: super_admin | Record a day's bank closing balance (once per day); correct it with a reason. Audited; shortfalls alert the owner |
| `GET /cms/alerts`, `GET /cms/alerts/count`, `POST /cms/alerts/:id/seen`, `POST /cms/alerts/seen-all` | super_admin | Owner alerts |
| `GET /cms/recharge-providers`, `PATCH /cms/recharge-providers/:code` | Any; editing super_admin, admin | Providers with priority and stats; on/off, name, priority |
| `GET`, `POST /cms/users`, `PATCH /cms/users/:id`, `POST /cms/users/:id/reset-totp` | super_admin | CMS accounts: create, role/status/name/password, reset 2FA |
| `GET /cms/audit-log` | super_admin | Audit entries, newest first, filter by entity type/action |

**Webhooks and health** (public; gateways call these)

- `POST /webhook/razorpay`, `POST /webhook/cashfree`: payment status callbacks
- `GET /health`

## Core flows

### Login
Request OTP (6 digits, valid 5 minutes for login) then verify. On success the API returns a 15-minute access token and a refresh token: an httpOnly cookie on the web, the response body for the native apps. Sessions live in Postgres (`user_sessions`), slide 90 days from last use (1-year cap), rotate the refresh token on every refresh, and revoke the whole session if an old token is reused. They can be ended one at a time, from the device list, or all at once. Details and how to test: [docs/phase-a-sessions.md](../docs/phase-a-sessions.md).

### Wallet top-up
1. Client calls `topup-initiate`; the server writes a PENDING top-up record, then creates the gateway order.
2. The user pays at the gateway.
3. The gateway calls the webhook. The server verifies the signature (401 if bad), records the event in Postgres so a redelivery is not processed twice, and applies the settlement rules: credit once when the paid amount matches (a success after an earlier failed attempt is credited too), and never move a credited top-up. Amount mismatches, refunds after a credit and similar cases are flagged in `wallet_topups."reviewReason"` for a person instead of being changed automatically. The client's own report of success is never trusted. Rules and how to test them: [docs/m10-webhook-hardening.md](../docs/m10-webhook-hardening.md).

### Mobile recharge
1. `initiate` reserves the amount in the wallet (a hold, keyed by the order id) and creates a service order.
2. An in-process event starts the order processor, which calls the recharge provider.
3. Success confirms the hold (money is spent). Failure releases it (money returns).

Service order states and allowed transitions:

```
INITIATED -> PROCESSING, FAILED
PROCESSING -> PENDING, SUCCESS, FAILED
PENDING -> SUCCESS, FAILED
SUCCESS, FAILED: terminal
```

### Notifications
Notifications go through a BullMQ queue (up to 3 attempts, exponential backoff). Single sends are processed directly; sends to more than 50 users are queued as a bulk job. Channels: push (FCM), email, SMS, in-app. Delivery respects each user's preferences stored in `user_preferences`. Push and the other channels are delivery only; they never decide a payment outcome. Triggers today: login alert on OTP request, new-device login, wallet credited, payment failed or refunded.

## Data model

- **Users and access:** `users`, `otps`, `user_devices`, `user_preferences`, `user_sessions`
- **CMS:** `cms_users` (bcrypt password, encrypted TOTP secret, lockout), `cms_sessions`, `cms_audit_log` (insert-only, enforced by a trigger), `daily_money_snapshots` (one row per IST day, BO2), `cms_money_actions` (two-person requests; one open per recharge, unique per maker request key), `cms_owner_alerts` (BO3), `daily_bank_checks` (one per IST day, BO4)
- **Money:** `wallets`, `wallet_ledger` (one entry per balance change, with the balance after), `transactions`, `wallet_topups` (with `reviewedAt`/`reviewedBy`/`reviewNote` for flagged ones, BO3)
- **Settings:** `payment_gateways` (on/off, single default, `config` jsonb with no secrets), `recharge_providers` (on/off, priority)
- **Orders:** `service_orders` (`needsReviewAt` = needs a person), `billers`, `bill_quotes`, `operator_circles`, `mobile_plans`, `plan_price_alerts`
- **Content:** `app_banners`, `app_services`, `search_items`
- **Notifications:** `notifications`
- **Rewards:** `reward_campaigns`, `reward_prizes`, `reward_coupon_codes`, `scratch_cards`, `referrals`, `reward_devices`

Money rules that matter when touching this code:
- Wallet, ledger, transactions and top-ups store integer **paise**. `service_orders.amount` and `mobile_plans` store decimal **rupees**. Convert explicitly.
- Each wallet change runs in a database transaction with a lock on the wallet row. The ledger has a unique `(walletId, idempotencyKey)` so a retried operation cannot credit or debit twice.
- Transaction states: pending, processing, completed, failed, cancelled, refunded.

## Integrations

| Integration | Used for | Status |
|---|---|---|
| Cashfree | Wallet top-ups, webhook | In use (sandbox or production by `CASHFREE_ENV`) |
| Razorpay | Adapter and webhook | Implemented; used for top-ups when it is the default gateway in the CMS and its keys are set |
| Firebase Cloud Messaging | Push notifications | Optional; enabled by config |
| Plans API | Daily mobile plan sync | Built, waiting for a vendor (`PLANS_API_URL`) |
| Twilio | Login codes by SMS | Built, waiting for an account (`TWILIO_*`) |
| MNP lookup API | Operator detection for a number | Built, waiting for a vendor; answers are kept 7 days |
| Demo recharge provider | Simulates recharges with a configurable success rate | Development and test only |

## Known gaps

- **No real recharge provider.** The next step for going live, together with the vendors for plans, operator lookup and SMS.
- **Recharge and bill results are not pushed.** They only appear on the notifications page. Notifications are made straight after the database commit, so a crash in between loses the message; History still shows the payment.
- **No refund API.** A gateway refund after a wallet credit is flagged, not reversed.
- **`GET /health` doesn't check Postgres or Redis.**
- **Behind a proxy, `req.ip` is the proxy's address** (no `trustProxy` setting yet), so limits per IP would count everyone together.
