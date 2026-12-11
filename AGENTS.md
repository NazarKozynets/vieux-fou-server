# Server development rules

Start with the [documentation task map](docs/README.md), then the owning module README/source. Read architecture for boundary changes and development for commands. Historical reports are not current rules.

- Keep HTTP controllers responsible for transport validation, delegation and documented delivery only. Do not import database handles or persistence adapters into controllers.
- Domain/application code stays framework-free. Use the existing async ports and Nest composition roots; do not introduce a second persistence architecture, generic base repositories, event buses or CQRS without a demonstrated need.
- Catalog owns current product facts. Orders own saved purchase snapshots, normalization, shipping and idempotency. A replay must use its saved snapshot even when the current catalog changes or is unavailable.
- `OrdersRepository.saveOnce` atomically inserts or returns the winner. Compare that winner before returning success. Keep legacy fingerprint property order stable.
- Database startup applies migrations before constructing adapters. PostgreSQL is the only runtime database; share the bounded pool through DatabaseModule, never create a pool per request. `Sql.batch` owns its whole transaction.
- Use explicit public input/output types and HTTP response DTOs with Swagger documentation. Update the server OpenAPI snapshot and the client's vendored contract together for intentional contract changes.
- Follow Prettier, two-space indentation, braces and blank lines between coherent stages/methods. Comments explain invariants, races and compatibility; do not narrate CRUD.
- Public writes have a bounded process-local admission budget. Never trust arbitrary forwarding headers. Keep capacity-test overrides confined to disposable child processes.
- Use synthetic data in tests. Do not read or write the working store database for verification. Do not deploy, push, commit unrelated work, remove artifacts or run cleanup automatically.
- The sibling local fitting preparation service is outside this review and under active development. Do not traverse or change it.

Before reporting completion, run the checks in the development guide, including the compiled HTTP graph and meaningful real-database failure cases. Document checks that could not run.
