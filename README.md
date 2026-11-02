# Vieux Fou server

Development references: [rules](AGENTS.md), [module ownership and checks](docs/development.md), [security model](SECURITY.md), [quality review](docs/quality-review-2026-11-02.md) and [roadmap](docs/roadmap.md).

Independent NestJS + TypeScript API. Requires Node.js 24 and npm. SQLite works locally without another service; PostgreSQL is an optional adapter. This repository installs, tests and builds without the client or a parent workspace.

```sh
npm ci
npm run build
npm start
```

API: `http://127.0.0.1:3000/api/health`. Development watch: `npm run start:dev` (alias: `npm run dev`); it compiles TypeScript and copies SQL migrations before launching, including on a fresh checkout. Restart the watcher after editing SQL migration files. To override settings, copy `.env.example` to `.env`; `start`, `dev` and `db:migrate` load it. Database migrations run at startup. Local data lives in ignored `data/vieux-fou.sqlite`; no customer records or subscriber emails are in Git.

```sh
npm run lint
npm run typecheck
npm test
npm run check:architecture
npm run build
npm run openapi:check
npm run test:smoke
```

The smoke check starts the compiled Nest application with a temporary SQLite database and checks the HTTP contract, validation, checkout, idempotency and subscription persistence. It does not change local shop data. PostgreSQL integration is separate: configure an explicitly disposable test database through `TEST_DATABASE_URL`, then run `npm run test:postgres` after building. The script creates and removes its own temporary schema. It fails if the URL is absent.

| Method | Path                  | Behavior                                        |
| ------ | --------------------- | ----------------------------------------------- |
| GET    | `/api/products`       | Catalog with local image URLs                   |
| GET    | `/api/products/:slug` | Product or 404                                  |
| GET    | `/api/store-config`   | Currency and current shipping policy            |
| POST   | `/api/orders`         | Validated demo order; saved receipt, no payment |
| POST   | `/api/newsletter`     | Subscription with explicit consent              |
| GET    | `/api/health`         | Process readiness after database initialization |
| GET    | `/api/openapi.json`   | Versioned API contract                          |

`openapi/openapi.json` is tracked. After changing DTOs/controllers, run `npm run build` and `npm run openapi:export`, review the contract, then transfer that file to the separately versioned client. Client types are generated from its vendored snapshot. Neither repository imports sibling source code.

See [architecture](docs/architecture.md) for layer boundaries, database adapters and extension points. See [infrastructure](docs/infrastructure.md) for Docker, PostgreSQL, Compose and GitHub Actions templates. CI builds images without publishing them. There are no Git remotes or deployment credentials in this setup.
