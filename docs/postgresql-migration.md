# PostgreSQL migration

PostgreSQL 17 is the application's only runtime database. The API, catalog, orders,
newsletter and prepared fitting records use one bounded connection pool. The local
3D preparation service outside this repository is excluded from this migration.

## Implementation and verification

1. Require explicit PostgreSQL settings (`DATABASE_URL` on the host, separate `PG*` variables in containers); reject legacy SQLite configuration.
2. Keep existing domain ports, idempotency fingerprints and HTTP contracts.
3. Seed the persistent catalog without overwriting existing products.
4. Run migrations, repository tests, HTTP checks and load scenarios on PostgreSQL.
   Tests use disposable schemas and never the application's working tables.
5. Import legacy SQLite records in one transaction, preserving identifiers,
   snapshots and fingerprints. A conflicting target record aborts the import.
6. Verify the imported data, document startup and preserve the source SQLite file.

## Local startup

See the repository README and `.env.example`. Build before running database scripts.
The Docker database is published on loopback port 15432 so an existing PostgreSQL
on port 5432 can continue running. Production deployments should supply their own
`DATABASE_URL` and credentials through their secret manager.

## Legacy data

`npm run db:import:sqlite -- --source <absolute-path>` reads a SQLite database in
read-only mode and imports it into `DATABASE_URL`. Run this with API writers stopped.
The source is retained. Repeating an identical import is safe; differing existing
records are rejected, never overwritten. Schema migrations are managed separately
by PostgreSQL and are not copied from SQLite.

Historical quality-review reports describe the database used at their original
date; they are not PostgreSQL benchmark results.

## Verified locally, 2026-11-02

- Imported 4 orders and 2 subscriptions. Compared every saved order, customer,
  receipt and fingerprint against the source; subscription emails/timestamps match.
  Repeating the import created no duplicates. The source SQLite file is retained.
- The running Docker API and PostgreSQL are healthy. Direct API calls and the
  client's existing `/api` proxy return health and the four persistent products.
  The PostgreSQL instance already listening on 5432 was not changed; this project's
  database uses loopback port 15432.
- 36 tests pass, including PostgreSQL migration replay, concurrent order winners,
  rollback, legacy import of all seven tables, sequence continuation and catalog
  seed conflicts. Lint, formatting, types, dependency boundaries, build, OpenAPI
  freshness, HTTP smoke/admission/reception and explicit PostgreSQL integration pass.
  The API image builds and starts with separate container `PG*` credentials.
- Independent review findings about slug collisions and URL delimiters in database
  passwords were reproduced, fixed and covered by regression tests.

Capacity samples used isolated PostgreSQL schemas, synthetic traffic, a pool of 10,
and disabled write admission in the test child only. Fifteen samples covered
1/10/50/100/200 concurrent clients across read/write/mixed profiles, with no HTTP or
transport errors. The initial nine samples used 1 second warmup / 3 seconds measured;
the six samples at 100/200 used 2 seconds warmup / 5 seconds measured.

| Profile at 200 clients | Requests/second | p95 latency |
| ---------------------- | --------------- | ----------- |
| Read                   | 6666            | 44 ms       |
| Write                  | 1085            | 277 ms      |
| Mixed                  | 4497            | 119 ms      |

These are short local Windows/Docker samples on an i5-12400F, not production capacity
guarantees or a soak test. Raw synthetic reports remain ignored in
`data/benchmarks/postgres-load.json` and `postgres-load-high.json`.

The API is currently served by the server Compose project on port 3000. For host
watch mode, run `docker compose stop api` before `npm run dev`; leave PostgreSQL
running. Use the same database volume/topology when preserving the imported data.
