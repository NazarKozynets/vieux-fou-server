# Development guide

Node 24, npm and the repository lockfile are authoritative. This is an independent Nest application, not a parent npm workspace. Existing user changes must remain intact.

## Responsibilities and extension points

| Capability                                      | Owner                                             | Supported extension                                                            |
| ----------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| Current product facts                           | [catalog](../src/modules/catalog/README.md)       | Implement `CatalogReader`, change its provider in `CatalogModule`              |
| Orders and authoritative totals                 | [orders](../src/modules/orders/README.md)         | Change domain rules/use case; preserve the PostgreSQL adapter contract         |
| Consent-based email persistence                 | [newsletter](../src/modules/newsletter/README.md) | Use the subscription port; do not add external delivery inside an HTTP handler |
| Bank sessions and confirmed payment state       | [payments](../src/modules/payments/README.md)     | Preserve one-invoice reservation and authenticated reconciliation              |
| Ukrainian delivery directories                  | [delivery](../src/modules/delivery/README.md)     | Provider adapters and fresh branch validation; no shipment creation            |
| Process health                                  | [health](../src/modules/health/README.md)         | Keep liveness cheap; add separately named dependency readiness if needed       |
| Config, connections, transactions, HTTP budgets | [infrastructure](../src/infrastructure/README.md) | Keep operational mechanisms outside business modules                           |

The prepared-fitting code is not registered in `AppModule` and exposes no active HTTP routes. Do not mistake the presence of tables or a directory for a live feature. The sibling preparation service is excluded from this review.

Use the smallest meaningful seam: a pure function for an algorithm, a use case for workflow ownership, a port for an actual adapter boundary. An interface or directory alone does not enforce encapsulation. `check:architecture` enforces the dependency direction and prohibits persistence imports from HTTP presentation.

## Change procedure

1. Trace callers, validation, rules, persistence, responses and failure paths.
2. Reproduce a defect with a focused behavioral test before fixing it.
3. Keep controllers thin and declare public return types. Keep SQL parameterized.
4. Update module documentation when ownership or contracts change.
5. Run the checks below. Do not equate mocked persistence with atomicity.

```sh
npm run lint
npm run format:check
npm run typecheck
npm run check:architecture
npm test
npm run build
npm run openapi:check
npm run test:smoke
npm run test:checkout
npm run test:admin
npm run test:admission
npm run test:reception
npm run test:postgres:local
```

`format` writes formatting; `format:check` is read-only. Real PostgreSQL verification uses Docker and removes only its own randomly named container. Alternatively set `TEST_DATABASE_URL` to an explicitly disposable database and use `test:postgres`. Never point it at store data.

For intentional API changes: build, `npm run openapi:export`, review `openapi/openapi.json`, transfer it to client `contracts/openapi.json`, generate client types and run both freshness checks. Generation is offline; no shared runtime package couples releases.

For owner API changes, review `openapi/admin.openapi.json`, synchronize the CRM copy and run the compiled admin smoke test. [Owner CRM setup](admin-crm.md).

## Capacity and operation

`npm run test:load` launches a production module graph on an ephemeral loopback port with an isolated PostgreSQL schema. It disables write admission only in that child. Defaults: 1/5/10/25/50/100/200 clients, 10 seconds warmup, 30 seconds measurement, separate read/write/mixed traffic, three measurements at the last successful level. A >1% error rate ends escalation for that profile. The mixed profile is 80% reads, 15% orders and 5% subscriptions.

Use `-- --seconds 5 --warmup 2 --repeat 1` for a short comparison. JSON checkpoints include machine details, p50/p95/p99, throughput, status counts, CPU, RSS and event-loop delay. A successful highest step is a measured ceiling of this experiment, not proof of unlimited capacity.

PostgreSQL is mandatory. Budget the sum of all process pools against database connection capacity, preserve durable commits, and measure database CPU/IO alongside API latency. Tests use their own schemas; never use application data for load measurements. Test scripts automatically start a disposable PostgreSQL 17 container unless `TEST_DATABASE_URL` is supplied. Reports default to ignored `data/benchmarks/postgres-load.json`.

`WRITE_LIMIT_PER_MINUTE` defaults to 120 per transport peer, with an aggregate ceiling of ten times that per process and bounded client tracking. The fixed window resets after 60 seconds. Zero is an explicit isolated-test override. Limits are not authentication or a distributed anti-abuse system. With an untrusted proxy the peer is the proxy itself, so its clients share a bucket; configure ingress limits and a verified trusted-proxy policy before treating this as a per-user quota. Do not enable blanket forwarding-header trust.

JSON bodies are capped at 16 KiB; header/request reception timeouts are 10/15 seconds. HTTP 413/429 are documented. Health/catalog reads remain available when write admission is exhausted. Retention, production TLS, secrets and deployment-specific proxy trust belong to the actual hosting configuration.

## Checkout modules

- `src/modules/payments/README.md`: provider availability, create-once invoices,
  trusted callbacks, payment truth and operational recovery.
- `src/modules/delivery/README.md`: official city/branch contracts, bounded caching
  and fresh destination validation.
- `docs/checkout-activation.md`: owner/account steps before any real acceptance.

Changing payment/delivery contracts requires rebuilding/exporting OpenAPI and
regenerating the client's vendored schema. Fixture test credentials belong only
inside isolated test processes, never `.env` or a running store instance. Do not
validate a payment implementation by making a real charge without owner approval.
