# Architecture

The backend uses functional modules and the Clean/Onion dependency rule. Catalog, orders, delivery, payments, newsletter and health are ordinary modules. There are no DDD aggregates, domain-event buses, CQRS handlers, base repositories or value-object hierarchies.

```mermaid
flowchart LR
  HTTP[HTTP controllers and DTO validation] --> UseCases[Application use cases]
  UseCases --> Rules[Plain domain types and policies]
  UseCases --> Ports[Async application ports]
  PG[PostgreSQL adapters] -. implement .-> Ports
  Nest[Nest module composition] --> UseCases
  Nest --> PG
```

Each feature lives in `src/modules/<feature>`. `domain` contains types and rules; `application` contains use cases and ports; `infrastructure` implements those ports; `presentation/http` owns Nest controllers, validation and Swagger DTOs. The `<feature>.module.ts` file wires the outer adapters to plain use-case constructors. Shared errors are in `src/shared/domain`; infrastructure for configuration, connections and migrations is outside the core.

`npm run check:architecture` analyzes TypeScript imports, including type-only imports. Domain/application code can depend only on core code. Domain cannot import application, and cycles, unresolved imports and sibling repository dependencies fail the check. Test imports are excluded from the core-only rule so tests can use Vitest. The core has no Nest decorators, HTTP exceptions, SQL queries, database handles or Node crypto dependencies.

## Orders

`CreateOrderUseCase` reads authoritative catalog facts through a narrow async port. Domain policy merges variants, rejects unavailable sizes/invalid quantities, and calculates shipping. The use case normalizes customer fields and uses an injected identity implementation for UUIDs/fingerprints. The existing canonical fingerprint shape is retained so persisted SQLite requests can be retried after the refactor.

`OrdersRepository.saveOnce` must atomically insert the complete order or return the already saved winner for that request ID. The PostgreSQL adapter implements this with a unique constraint and `ON CONFLICT(request_id) DO NOTHING`. The application compares fingerprints on both the initial lookup and the atomic winner. A retry returns the same receipt; changed content returns a conflict; a persistence failure never returns a successful receipt. Receipts omit customer contact/address information. New checkout orders save payment and verified delivery snapshots with status `placed`; only the payments module owns bank-confirmed paid state. Legacy requests without checkout fields remain demo-compatible.

The shipping policy is owned by the server and exposed at `/api/store-config`. Independently released clients read those values instead of importing server constants. Final prices/totals always come from the server.

Catalog display names and prices may change after a receipt is saved. Retry comparisons use the saved line names/prices with the caller's current normalized item/customer fields, preserving the legacy canonical fingerprint format. This applies to both an initial lookup and a concurrent atomic winner; new orders use the current catalog. Renaming products does not rewrite stored receipts.

## Persistence and migrations

`openDatabase` opens one bounded PostgreSQL pool from explicit PostgreSQL connection settings, applies
ordered SQL migrations in a transaction protected by an advisory lock, and owns
graceful shutdown. `schema_migrations` prevents repeated application. The clean
build copies SQL migrations into `dist`; runtime does not import `node:sqlite`.
`DB_POOL_SIZE` defaults to 10 per API process, not per module.

`CatalogModule` registers `DatabaseCatalogRepository` and seeds the four sample
products with `ON CONFLICT DO NOTHING` (both ID and slug uniqueness). Existing imported product facts survive
restarts. `StaticCatalogRepository` remains a pure test fixture, not a runtime
provider. Catalog, order and newsletter adapters share the same pool through
`DatabaseModule`. Use cases and HTTP contracts remain independent of storage.

Tests, OpenAPI generation, HTTP checks and load scenarios use PostgreSQL and
random disposable schemas. Legacy SQLite data can be copied once with the explicit
read-only [migration tool](postgresql-migration.md); saved fingerprints and receipts
are preserved. New migrations must be additive, rather than rewriting applied SQL.

Prepared fitting tables remain compatible with their server-side repositories;
lease selection uses `FOR UPDATE SKIP LOCKED`. The separate local preparation
service is outside this migration and is not a dependency of the API.

## Errors and contracts

Business errors carry framework-free codes; the HTTP filter maps them to 400/404/409/503. DTOs own transport validation and reject unknown fields. Unexpected infrastructure exceptions remain server failures. There is no public order-list/customer-data endpoint.

Swagger is generated from the real production module graph. `openapi:check` compares that document to the committed snapshot. `test:smoke` checks that the live HTTP document matches the snapshot too. Client contract upgrades are explicit file transfers between repositories, followed by offline generation and review; no shared package couples their release cycles.

## Payments and delivery

[Checkout design](checkout-design.md) defines the order/payment/directory boundaries.
Orders export a narrow payable-order reader, excluding customer data and demo
orders. Payments consume it and own `checkout_payments`; no payment controller
reads orders or database handles directly. Delivery exports an authoritative
selection resolver; order replay uses the saved snapshot without calling carriers.

Provider adapters isolate the real variation between two banks and two couriers.
A unique order payment reservation prevents concurrent invoice creation. Unknown
remote outcomes require reconciliation; no network failure authorizes recreating
an invoice. Signed callbacks are checked against merchant-accessible bank truth.
Official directory queries use bounded/coalesced server-side requests and caches;
selection validity is checked afresh rather than inferred from a search cache.

[Activation](checkout-activation.md) is separate from fixture verification: merchant
accounts, tokens, public HTTPS and real courier contract checks are not available yet.
