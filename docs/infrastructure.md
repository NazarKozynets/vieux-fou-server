# Infrastructure

The API requires Node 24 and PostgreSQL 17. The client is an independently built
HTTP consumer; it has no database connection or database credentials.

## Host development

1. Copy `.env.example` to `.env` and set a unique URL-safe password in both
   `POSTGRES_PASSWORD` and `DATABASE_URL` (percent-encode special URL characters).
2. Run `docker compose up -d postgres`, or supply another PostgreSQL connection.
3. Run `npm ci`, `npm run build`, then `npm start` or `npm run dev`.

`DATABASE_URL` is required for host startup. There is no SQLite fallback. Host
Node connects to `127.0.0.1:15432`. Compose containers receive separate raw
`PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE` credentials and connect to
`postgres:5432`; configuration encodes them into a URL. Do not percent-encode
`POSTGRES_PASSWORD`; percent-encode it only inside the host `DATABASE_URL`.
`DB_POOL_SIZE` defaults to 10 per process. Migrations run before adapters start;
`npm run db:migrate` applies them without serving HTTP.

Changing PostgreSQL user/password/database initialization variables does not
change an existing volume's credentials. Keep `.env` private and out of Git.

## Containers

From this repository, `docker compose up --build -d` runs API and PostgreSQL.
From the parent folder, `docker compose --env-file server/.env up --build -d`
runs client, API and PostgreSQL together. The two Compose projects have separate
volumes: use one topology consistently or explicitly migrate its data.

API and PostgreSQL ports bind to loopback. PostgreSQL persists in `postgres-data`;
API containers hold no working database files. PostgreSQL health is required before
API startup. The API image runs as `node`, includes compiled migrations and has a
healthcheck. Never run `docker compose down --volumes` against data you need.

## Tests and load

All persistence checks use real PostgreSQL 17. Without `TEST_DATABASE_URL`, local
scripts create a temporary container with random credentials and a dynamic loopback
port. Each check creates a random schema, closes its app/pools, drops that schema,
and removes its own container. Supplied test credentials must have CREATE SCHEMA
permission in a disposable database. DATABASE_URL is never a test fallback.

Build first, then run `npm test`, `npm run openapi:check`, `npm run test:smoke`,
`npm run test:admission`, `npm run test:reception` and
`npm run test:postgres:local`. The last command verifies concurrent order winners,
replay after restart, migration replay and rollback on real PostgreSQL.
`npm run test:load -- --seconds 5 --warmup 2 --repeat 1` is a short local capacity
sample, not a production SLA. Reports live in ignored `data/benchmarks/`.

CI provides a PostgreSQL service to the same checks, then builds the API image
without publishing it. The public OpenAPI snapshot is unchanged by this migration.

## Legacy migration and backup

See [PostgreSQL migration](postgresql-migration.md) for the read-only SQLite import.
Stop API writers while importing. Conflicting target data aborts the transaction;
no target records are overwritten. Retain the original SQLite file until the
PostgreSQL dataset and its backup/restore procedure have been verified.

Back up PostgreSQL with `pg_dump --format=custom` using a private environment or
service file for credentials. Restore into a separate database with `pg_restore`,
verify counts and representative records before switching DATABASE_URL. Test
restore regularly; a Docker volume alone is not a backup. Production TLS, secret
rotation, retention and database access controls depend on the hosting topology.
