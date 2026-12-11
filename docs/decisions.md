# Feature decisions — current status and provenance

This is a reading index, not a claim that every historical proposal shipped. Dates are from existing records; entries without a new approval retain their existing scope. [Full history](history.md).

| Decision                                                      | Current status                                          | Reason / source                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Separate client/server repositories and offline API snapshots | Retained                                                | Independent installation/releases; current architecture and API docs       |
| PostgreSQL as only server runtime database                    | Retained                                                | Current infrastructure; SQLite belongs to legacy import/history            |
| Preserve request keys and saved purchase snapshots            | Retained                                                | Safe retry after catalog/provider changes; checkout/order owner docs       |
| Payments and Ukrainian branch selection                       | Implemented; live activation open                       | Server activation runbook separates fixture tests from merchant acceptance |
| 3D fitting                                                    | Deferred on feat/prepared-try-on                        | 2026-12-02 branch separation; main-site-branches.md                        |
| Seller console, stock, notifications, fulfillment             | Planned launch work                                     | 2026-12-11 readiness assessment; server roadmap L1–L6                      |
| The Four Horseman first-collection banner                     | Idea recorded 2026-12-11; design/implementation pending | Owner's attached four-riders reference; roadmap C1                         |
| Recent-purchase feed                                          | Idea recorded 2026-12-11; rules/implementation pending  | Owner request “someone just bought this”; roadmap G1                       |

## 2026-12-11 — Separate owner CRM

Owner selected `NazarKozynets/vieux-fou-crm` for the admin interface: order counts, order management and product creation/editing. Server retains persistence, authorization and business rules. CRM implementation remains open under server roadmap L2.
