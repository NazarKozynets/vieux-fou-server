# Security model

The current API has public catalog/settings reads and anonymous demo-order/newsletter writes. It has no login, payment processor, public order listing or subscriber listing. CORS is a browser-origin policy, not authorization.

Orders contain contact/address data in private storage; public receipts exclude it. Keep `.env`, databases, backups and scan artifacts out of Git and public web roots. Use synthetic records for tests. Never log request bodies, database URLs or customer fields as diagnostics.

Transport validation rejects unknown fields and bounds line count, quantities and field lengths. Prices come from the server. SQL uses parameters. JSON bodies are limited to 16 KiB, and public write endpoints have process-local 60-second budgets; 413/429 are part of the API. Peer-IP limits behind a proxy are not user quotas without a deliberate trusted-proxy policy.

See [development](docs/development.md) for verification and operational limits, [infrastructure](docs/infrastructure.md) for deployment templates and the [quality review](docs/quality-review-2026-11-02.md) for measured results and remaining tooling limitations. Report sensitive findings privately to the repository owner; do not publish customer data or credentials in issues.
