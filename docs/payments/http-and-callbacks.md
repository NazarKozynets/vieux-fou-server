# HTTP contract

[Module entry](../../src/modules/payments/README.md). Detailed reference; read for this task only.

- `GET /payments/options`: `{ methods: [{ id, available }] }` for `monobank`, `liqpay`, `cod`.
- `POST /payments/session` and `POST /payments/status`: `{ requestId: UUID }` body only.
- Responses: `{ status, provider, checkout? }`; checkout appears while pending or for an eligible failed same-invoice retry. Expired invoices have no stale handoff and are never recreated automatically.
- Redirect checkout: `{ kind: "redirect", url }` for Mono.
- Form checkout: `{ kind: "form", url, fields: { data, signature } }` for LiqPay.
  Submit fields with an HTML POST. Never put signed checkout fields in a GET URL.
- Status: `creating`, `pending`, `paid`, `failed`, `expired`, `reversed`,
  `reconciliation_required`, `cod_due`. COD means payment remains due.
- The private random request UUID is a possession capability. Do not place it in
  URLs, browser returns, receipts, analytics or logs. The public order UUID appears
  only in the deterministic provider reference `vf_<order ID>`.

Bootstrap must enable Nest `rawBody: true` and retain the JSON parser's raw-body
capture. Mono verifies the exact raw bytes with `X-Sign`, using the public key
endpoint (cached for one hour). Concurrent key fetches coalesce, and failed/forced
refresh attempts have a one-minute cooldown, including during key rotation.
After verification it reads the invoice with the merchant token and requires
matching invoice ID, reference, amount and currency. This authenticated read binds
the invoice to this merchant and supplies the authoritative status and timestamp.
Enable a bounded `application/x-www-form-urlencoded` body parser for LiqPay.
Both callback endpoints return HTTP 200 only after verification/reconciliation.
Apply existing public-write admission limits to session/status; callback delivery
also needs a bounded ingress policy that accommodates legitimate bank retries.
