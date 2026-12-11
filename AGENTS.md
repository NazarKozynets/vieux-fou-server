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

## Commit cadence

- Create small, focused commits throughout authorized work: commit each completed, verified logical change before starting the next independent task. Do not accumulate a whole feature batch or thousands of edits into one final commit.
- For a large task, commit after each working, independently reviewable milestone. Keep implementation, its tests and directly related documentation together; do not commit broken intermediate states merely to increase frequency.
- Before each commit, inspect status and the staged diff, and run checks appropriate to that change. Documentation-only changes need formatting, link review and `git diff --check`; they do not require unrelated runtime suites.
- Stage only files belonging to that change. Preserve other uncommitted work and exclude secrets, runtime data and generated artifacts. Use a message describing the concrete result.
- Use the configured owner's author/committer identity (Nazar Kozynets / NazarKozynets), without an agent co-author. Local commits are expected by default for implementation tasks; an explicit no-commit or read-only request takes precedence. Push and merge still require user authorization.

Before reporting completion, run the checks in the development guide, including the compiled HTTP graph and meaningful real-database failure cases. Document checks that could not run.
