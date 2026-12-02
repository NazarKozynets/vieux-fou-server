# Security model

The current API has public catalog/settings/delivery reads and anonymous order/newsletter writes. Bank-hosted acquiring is handled by monobank and LiqPay; there is no login, public order listing or subscriber listing. CORS is a browser-origin policy, not authorization.

Orders contain contact/address data in private storage; public receipts exclude it. Keep `.env`, databases, backups and scan artifacts out of Git and public web roots. Use synthetic records for tests. Never log request bodies, database URLs or customer fields as diagnostics.

Transport validation rejects unknown fields and bounds line count, quantities and field lengths. Prices come from the server. SQL uses parameters. JSON bodies are limited to 16 KiB, and public write endpoints have process-local 60-second budgets; 413/429 are part of the API. Peer-IP limits behind a proxy are not user quotas without a deliberate trusted-proxy policy.

See [development](docs/development.md) for verification and operational limits, [infrastructure](docs/infrastructure.md) for deployment templates and the [quality review](docs/quality-review-2026-11-02.md) for measured results and remaining tooling limitations. Report sensitive findings privately to the repository owner; do not publish customer data or credentials in issues.

## Payments and private order capabilities

Bank credentials stay server-side. Card details go only to hosted bank pages.
Receipt/session/status POST endpoints require the random request UUID as a private
capability; responses exclude customer contacts. Do not put it in URLs, analytics,
access logs or provider references. The storefront stores only the private request
capability and public receipt in sessionStorage, never entered customer contacts.

Only verified callbacks or authenticated bank status reads may confirm payment.
Validate bank signatures over the correct raw/form payload, merchant ownership,
reference, invoice/attempt identity, saved amount and currency. Browser returns,
COD and sandbox results cannot mark an order paid. Webhooks have independent
bounded provider work rather than sharing the anonymous browser write quota.
Unknown bank-create outcomes are reconciled, never blindly retried as new invoices.

Delivery IDs are revalidated server-side at purchase; client labels and cached
search results cannot authorize a closed or unrelated branch. API directory keys
must never enter client bundles. Read the activation guide before inserting live
merchant keys; no live account/payment testing occurred during implementation.
