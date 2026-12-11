# Server documentation map

Current application: `codex/main-site`. Read [agent entry](../AGENTS.md), select one task below, inspect its owner/source, then read deeper only as needed. Do not bulk-load history, design assets or all module manuals.

| Task                                   | Start here                                                                |
| -------------------------------------- | ------------------------------------------------------------------------- |
| Product facts                          | [Catalog](../src/modules/catalog/README.md)                               |
| Saved orders/prices/idempotency        | [Orders](../src/modules/orders/README.md)                                 |
| Bank sessions/callbacks/recovery       | [Payments](../src/modules/payments/README.md)                             |
| Cities/branches/destinations           | [Delivery](../src/modules/delivery/README.md)                             |
| Consent persistence                    | [Newsletter](../src/modules/newsletter/README.md)                         |
| Liveness                               | [Health](../src/modules/health/README.md)                                 |
| Boundaries                             | [Architecture](architecture.md)                                           |
| Database migration/restore             | [Infrastructure](infrastructure.md), [migration](postgresql-migration.md) |
| Commands and checks                    | [Development](development.md)                                             |
| Hosting/configuration                  | [Infrastructure](infrastructure.md), [security](../SECURITY.md)           |
| Next features/status                   | [Roadmap](roadmap.md), [decisions](decisions.md)                          |
| Owner access and admin workflow        | [CRM](admin-crm.md)                                                       |
| Product colors, stock and reservations | [Inventory](inventory.md)                                                 |
| Branch recovery                        | [Branch guide](main-site-branches.md)                                     |
| Why an older choice existed            | [History index](history.md)                                               |

## Documentation ownership

AGENTS contains universal invariants and routing only. Module READMEs own capabilities, contracts, invariants and verification. Task guides own detailed UI/provider rules. README owns startup; development owns the full check list; the server roadmap owns launch status. Source and generated contracts must confirm behavioral claims.

When behavior changes, update its current owner document and decision entry together. Historical plans/reports retain dates and evidence; never treat their commands, test counts, storage choices or design approvals as present truth. Planned features do not become implemented by being listed in a roadmap.
