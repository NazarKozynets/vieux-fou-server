# Engineering roadmap

## Current hardening

- Preserve saved-order replay independently of current catalog availability.
- Keep transport/persistence boundaries executable and HTTP contracts explicit.
- Run real PostgreSQL failure and concurrency checks, formatting and API freshness in CI.
- Keep public writes/body reception bounded and diagnostic errors visible without custom request-body logging.
- Retain reproducible local capacity measurements and documentation of their limits.

## Before public deployment

- Resolve the Windows Codex Security runtime crash and complete the retained Standard scans; manual review and dependency advisories are not a substitute for a successful automated scan.
- Choose production hosting, TLS, secret delivery, backup/restore retention and a verified proxy-trust policy for that topology. Existing Compose passwords are local placeholders.
- Measure PostgreSQL write latency, locking, resource usage and total pooled connections against the intended instance count. No arbitrary production RPS target has been agreed.
- Review development-only minimatch advisories when compatible upstream fixes exist; do not force a breaking dependency override.

## Only with a product requirement

Inventory reservation, notifications and automated shipping-label/fulfillment creation need their own requirements. Payments and branch selection are now implemented; live activation and provider acceptance follow docs/checkout-activation.md. Do not add an event bus, distributed services or a queue merely to prepare for them. The local preparation service remains outside this work.
