# Vieux Fou server

Active development: `codex/main-site` (shop). 3D fitting is deferred on `feat/prepared-try-on`; see [branch and recovery guide](docs/main-site-branches.md).

Start with the [documentation task map](docs/README.md) and [decision history](docs/decisions.md).

Development references: [rules](AGENTS.md), [module ownership and checks](docs/development.md), [owner CRM setup](docs/admin-crm.md), [security model](SECURITY.md), [quality review](docs/quality-review-2026-11-02.md) and [roadmap](docs/roadmap.md).

Independent NestJS + TypeScript API. Requires Node.js 24, npm and PostgreSQL 17. PostgreSQL is the only runtime database. This repository installs, tests and builds without the client or a parent workspace.

```sh
npm ci
# Copy .env.example to .env and set a unique database password.
docker compose up -d postgres
npm run build
npm start
```

API: `http://127.0.0.1:3000/api/health`. Development watch: `npm run start:dev` (alias: `npm run dev`); it compiles TypeScript and copies SQL migrations before launching, including on a fresh checkout. Restart the watcher after editing SQL migration files. To override settings, copy `.env.example` to `.env`; `start`, `dev` and `db:migrate` load it. Database migrations run at startup. The host connection in `DATABASE_URL` uses port 15432 by default. Docker persists PostgreSQL in its `postgres-data` volume; no customer records or subscriber emails are in Git. The old SQLite file is retained solely as a migration source; see [data migration](docs/postgresql-migration.md).

```sh
npm run lint
npm run typecheck
npm test
npm run check:architecture
npm run build
npm run openapi:check
npm run test:smoke
```

All persistence and HTTP checks use real PostgreSQL in isolated schemas. With Docker running,
`npm test`, `test:smoke`, `test:admission`, `test:reception`, `openapi:check` and
`test:postgres:local` provision and remove their own test containers. Alternatively
set `TEST_DATABASE_URL` to a disposable PostgreSQL database; each check removes
only its own schema. Tests never use `DATABASE_URL` or working shop tables.
The OpenAPI exporter also uses this isolated database. Build before HTTP checks.

| Method | Path                                                                      | Behavior                                              |
| ------ | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| GET    | `/api/products`                                                           | Catalog with local image URLs                         |
| GET    | `/api/products/:slug`                                                     | Product or 404                                        |
| GET    | `/api/store-config`                                                       | Currency and current shipping policy                  |
| POST   | `/api/orders`                                                             | Saved purchase order; legacy demo replay supported    |
| POST   | `/api/orders/receipt`                                                     | Public receipt lookup by private request UUID in body |
| GET    | `/api/payments/options`                                                   | Available payment methods                             |
| POST   | `/api/payments/session`, `/api/payments/status`                           | Create/resume one invoice; reconcile status           |
| POST   | `/api/payments/webhooks/monobank`, `/api/payments/webhooks/liqpay`        | Authenticated bank callbacks                          |
| GET    | `/api/delivery/options`, `/api/delivery/cities`, `/api/delivery/branches` | Carrier availability and directories                  |
| POST   | `/api/newsletter`                                                         | Subscription with explicit consent                    |
| GET    | `/api/health`                                                             | Process liveness; no per-request database probe       |
| GET    | `/api/openapi.json`                                                       | Versioned API contract                                |

`openapi/openapi.json` is tracked. After changing DTOs/controllers, run `npm run build` and `npm run openapi:export`, review the contract, then transfer that file to the separately versioned client. Client types are generated from its vendored snapshot. Neither repository imports sibling source code.

The same API serves the owner CRM at `/api/admin`. Owner sessions, orders, fulfillment, reporting and catalog editing use the separate `openapi/admin.openapi.json` contract. Run `npm run test:admin` after building to test the compiled admin API against isolated PostgreSQL.

See [architecture](docs/architecture.md) for layer boundaries, database adapters and extension points. See [infrastructure](docs/infrastructure.md) for Docker, PostgreSQL, Compose and GitHub Actions templates. CI builds images without publishing them. The GitHub origin is configured for this application. Deployment credentials remain outside Git.

## Payments and Ukrainian delivery

[Activation guide](docs/checkout-activation.md) covers merchant accounts, server-only
keys, HTTPS callbacks and real-provider acceptance. The owner has no keys yet:
monobank/LiqPay and both courier directories remain unavailable until configured.
COD is implemented for Ukraine, but selecting an official branch needs its courier
API credentials. No sample branches or simulated bank success appear in production.

New orders include immutable payment/destination choices; their `placed` receipt
is separate from bank-confirmed payment state. Existing demo receipts still replay.
`POST /orders/receipt` restores only a public receipt through the private request
UUID in the POST body. Never log or include this capability in URLs.
`npm run test:checkout` exercises the compiled API with disposable PostgreSQL,
fixture couriers and cryptographic bank signatures, without external provider calls.

## GitHub applications

- [Storefront](https://github.com/NazarKozynets/vieux-fou-web)
- [Server API and launch roadmap](https://github.com/NazarKozynets/vieux-fou-server)
- [Owner CRM/admin UI](https://github.com/NazarKozynets/vieux-fou-crm)

The current local shop branch is `codex/main-site`; its published initial version is on remote `main`. Historical branch guides describe earlier local snapshots.
