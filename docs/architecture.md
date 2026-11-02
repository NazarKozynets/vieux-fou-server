# Architecture

The backend uses functional modules and the Clean/Onion dependency rule. Catalog, orders, newsletter and health are ordinary modules. There are no DDD aggregates, domain-event buses, CQRS handlers, base repositories or value-object hierarchies.

```mermaid
flowchart LR
  HTTP[HTTP controllers and DTO validation] --> UseCases[Application use cases]
  UseCases --> Rules[Plain domain types and policies]
  UseCases --> Ports[Async application ports]
  SQLite[SQLite adapters] -. implement .-> Ports
  PG[PostgreSQL adapters] -. implement .-> Ports
  Static[Static catalog adapter] -. implement .-> Ports
  Nest[Nest module composition] --> UseCases
  Nest --> SQLite
  Nest --> PG
  Nest --> Static
```

Each feature lives in `src/modules/<feature>`. `domain` contains types and rules; `application` contains use cases and ports; `infrastructure` implements those ports; `presentation/http` owns Nest controllers, validation and Swagger DTOs. The `<feature>.module.ts` file wires the outer adapters to plain use-case constructors. Shared errors are in `src/shared/domain`; infrastructure for configuration, connections and migrations is outside the core.

`npm run check:architecture` analyzes TypeScript imports, including type-only imports. Domain/application code can depend only on core code. Domain cannot import application, and cycles, unresolved imports and sibling repository dependencies fail the check. Test imports are excluded from the core-only rule so tests can use Vitest. The core has no Nest decorators, HTTP exceptions, SQL queries, database handles or Node crypto dependencies.

## Orders

`CreateOrderUseCase` reads authoritative catalog facts through a narrow async port. Domain policy merges variants, rejects unavailable sizes/invalid quantities, and calculates shipping. The use case normalizes customer fields and uses an injected identity implementation for UUIDs/fingerprints. The existing canonical fingerprint shape is retained so persisted SQLite requests can be retried after the refactor.

`OrdersRepository.saveOnce` must atomically insert the complete order or return the already saved winner for that request ID. Both adapters implement this with a unique constraint and `ON CONFLICT(request_id) DO NOTHING`. The application compares fingerprints on both the initial lookup and the atomic winner. A retry returns the same receipt; changed content returns a conflict; a persistence failure never returns a successful receipt. Receipts omit customer contact/address information. Checkout is explicitly a demo and collects no payment.

The shipping policy is owned by the server and exposed at `/api/store-config`. Independently released clients read those values instead of importing server constants. Final prices/totals always come from the server.

Catalog display names and prices may change after a receipt is saved. Retry comparisons use the saved line names/prices with the caller's current normalized item/customer fields, preserving the legacy canonical fingerprint format. This applies to both an initial lookup and a concurrent atomic winner; new orders use the current catalog. Renaming products does not rewrite stored receipts.

## Persistence and migrations

`openDatabase` selects a discriminated SQLite/PostgreSQL connection from validated environment settings, applies ordered SQL migrations and supplies graceful shutdown. SQLite migrations use a transaction and preserve the original orders/newsletter schema. PostgreSQL migrations use a transaction plus an advisory lock. A `schema_migrations` table prevents repeated application. Migration files are copied into `dist` during the build; the runtime image needs only compiled output and production packages.

Use `DATABASE_DRIVER=postgres` plus `DATABASE_URL` to select the PostgreSQL adapters; use cases do not change. PostgreSQL uses parameterized queries, transactional migrations and a separate real-database CI job. The 2026-11-02 review also ran real PostgreSQL 17 locally in a disposable Docker container: concurrent winners, restart/retry, migration replay and batch rollback passed. See [development](development.md) for reproducing this without using working store data.

The catalog currently uses `StaticCatalogRepository` with the existing four CLO sample products. To connect a database-backed catalog, implement `CatalogReader` and change its provider in `CatalogModule`; do not add database imports to use cases. To add a feature, follow the same four small layers only where they carry behavior. Health needs only HTTP presentation and module composition.

## Errors and contracts

Business errors carry framework-free codes; the HTTP filter maps them to 400/404/409. DTOs own transport validation and reject unknown fields. Unexpected infrastructure exceptions remain server failures. There is no public order-list/customer-data endpoint.

Swagger is generated from the real production module graph. `openapi:check` compares that document to the committed snapshot. `test:smoke` checks that the live HTTP document matches the snapshot too. Client contract upgrades are explicit file transfers between repositories, followed by offline generation and review; no shared package couples their release cycles.
