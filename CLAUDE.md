# onepe_be — backend

NestJS 11 on Fastify 5, TypeORM, PostgreSQL 15, Redis 7, BullMQ. One app, port 4000. Yarn 4.
General rules are in `../CLAUDE.md`. Features, routes and data model are in `README.md`.

## Commands

| Task | Command |
|---|---|
| Install | `corepack enable && yarn install` |
| Database and Redis | `docker compose up -d postgres redis` |
| Run | `yarn start:dev` |
| Typecheck | `npx tsc --noEmit -p tsconfig.build.json` |
| Lint, read-only | `npx eslint "src/**/*.ts"` (`yarn lint` also rewrites files) |
| Integration tests | `yarn test:integration [file]` — real Postgres and Redis, separate `onepe_test` database. There are no unit tests |
| Migrations ⚠ ask first | `yarn migration:run`, `yarn migration:revert` |
| First CMS admin | `yarn cms:create-admin` (interactive; also accepts piped lines) |

On Windows, use the upper-case `R:\` path; a lower-case one breaks TypeORM entity loading.

## Where things are

- `src/controllers/`, `src/dtos/`: HTTP routes and their DTOs
- `src/modules/<domain>/`: business logic
- `src/modules/database/`: entities, migrations, repositories
- `src/config/`: typed settings; list new variables in `example.env`
- `src/shared/`: guards, errors, pipes, enums, error codes
- `test/integration/`: integration tests

## Must know

- **Units:** wallet, transactions and top-ups are paise. Plans and service orders are rupees.
- **Money changes:** agree the plan first, add an integration test, then run the `financial-reviewer` agent.
- **Lock order:** wallet row first, then transaction. No provider calls inside a transaction.
- **Unclear provider result:** treat it as unknown. Keep the hold; never mark it failed.
- **Migrations:** never edit an existing one. `synchronize` stays off.
- **Auth:** a route is protected only with `AuthGuard` and `@IsAuthenticated(true)` together.
- **CMS:** admin routes live under `/cms/*` in `src/controllers/cms/`, guarded by `CmsAuthGuard` (+ `@CmsRoles`). Never reuse customer auth there. Every CMS write goes through `CmsAuditService.audited()` (audit row in the same transaction, cache cleared after commit).
- **Errors:** OTP errors are 4xx but never 401, because the frontend refreshes the token on 401.
- **Contract:** the route `/wallet/trasaction-history` is misspelled on purpose; the frontend uses it.
- **Payment starts:** recharges and top-ups need a `clientRequestId`; a repeat gets the first order. Recharges also need `expectedAmount`.
- **Websites:** only listed ones may call the API (`src/bootstrap/cors.ts`). A new HTTP method must be added there too.
- **Time:** the server runs on UTC. A new entry point imports `src/bootstrap/require-utc.ts` first.
- **Not live yet:** the only recharge provider is the demo one, in development and test. SMS goes through Twilio once its keys are set. The dev OTP needs `OTP_DEV_BYPASS=true`.

## Tools and docs

- Rules: `../.claude/rules/` — read the matching file before editing (`financial-safety`, `database-typeorm`, `payments-providers`, `redis-queues-workers`, `backend-conventions`, `nestjs-typescript`)
- Skills: `/new-migration`, `/payment-flow-audit`, `/verify`
- Plan and status: `../docs/mvp-todo-milestones.md`; decisions per milestone: `../docs/m*.md`
- Demo walkthrough: `../docs/demo-runbook.md`
- Topics: `docs/notifications.md`, `docs/banners.md`, `docs/database-migrations.md`
