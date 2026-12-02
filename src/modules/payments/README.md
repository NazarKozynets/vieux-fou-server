# Payments

Owns bank-hosted checkout sessions and payment truth. Orders owns the saved total,
currency, selected payment method and country. Its public `PAYABLE_ORDER_READER`
supplies only those fields plus order/request IDs; payment code cannot read customer
contacts. Legacy orders without an explicit supported payment method cannot be charged.

`Payments` orchestrates the framework-free reader/repository/gateway ports. HTTP
controllers validate transport and delegate. Bank crypto/HTTP and the PostgreSQL
adapter remain outside application/domain. The module shares `DatabaseModule`'s
pool and owns `checkout_payments`, added by `003_checkout_payments.sql`.

## Configuration

| Environment variable     | Meaning                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MONOBANK_TOKEN`         | Merchant acquiring token; server secret.                                                                                                                                       |
| `LIQPAY_PUBLIC_KEY`      | LiqPay merchant public key.                                                                                                                                                    |
| `LIQPAY_PRIVATE_KEY`     | LiqPay merchant signing secret.                                                                                                                                                |
| `PAYMENT_PUBLIC_API_URL` | Public HTTPS API base, including `/api` when applicable, without trailing slash/query/fragment. Callbacks append `/payments/webhooks/monobank` or `/payments/webhooks/liqpay`. |
| `PAYMENT_RETURN_URL`     | Fixed public HTTPS checkout return page. A fixed query such as `?payment=return` is allowed; no order capability or fragment in this URL.                                      |
| `PAYMENT_TEST_MODE`      | Explicit `true` for test credentials; default `false`. Test success is never represented as paid.                                                                              |

Each bank is available only when its credentials and both HTTPS URLs are configured.
COD remains available for eligible saved Ukrainian orders. No credentials are
provided by the repository. Acquiring activation, merchant approval and acceptance
of foreign-issued Visa/Mastercard depend on the bank merchant agreement; bank-hosted
card entry keeps card data outside this API. Use dedicated bank test credentials
with `PAYMENT_TEST_MODE=true`; a Mono test token has the same API shape as production.
LiqPay `sandbox_` merchant keys and sandbox callbacks also cannot establish paid.

## HTTP contract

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

## Persistence, races and recovery

The total is read exclusively from the saved order. Positive, safe integer UAH
totals are converted to integer kopecks with overflow checks. A unique `order_id`
reservation commits **before** any invoice request; concurrent losers return its
state. Mono create has no automatic retry. A timeout, malformed response or local
save failure leaves the reservation for reconciliation instead of creating another
invoice. A reservation left `creating` after a process crash becomes
`reconciliation_required` when status is queried after sixty seconds.

A late verified webhook can attach an invoice ID using the pre-reserved reference.
Status calls reconcile Mono by its known invoice ID and LiqPay by deterministic
order reference. Each gateway coalesces concurrent per-order status reads, holds a
two-second cooldown after completion/failure and caps tracking at 512 orders.
Signed webhook reconciliation remains independent of this browser polling budget.
When Mono's create response and webhook were both lost there is no
known invoice ID: preserve `reconciliation_required` and investigate the reference
in the merchant account. Do not delete the reservation or blindly repeat create.
Session retries reuse saved checkout data and never create another invoice.

Reconciliation locks the session row inside one transaction, requires provider,
reference, exact amount, UAH currency and provider identity. Mono invoice IDs and paid/reversed LiqPay attempts remain fixed; only a strictly newer merchant-confirmed LiqPay attempt can replace an unpaid payment ID. It
persists only identifiers, status, amount, provider time and bank checkout
instructions. LiqPay additionally checks the merchant public key and `pay` action;
Both banks additionally require merchant-authenticated current invoice/order status for callbacks. Exact concurrent callback replays coalesce through verification AND the PostgreSQL commit, with at most eight distinct pipelines per provider and retryable 503 overload responses. Provider lookups also retain their own bounds. Completed callback reads are not cached, so a later bank transition is observed. LiqPay wait_compensation confirms successful payment before merchant payout; try_again remains failed with the same hosted retry. All test guards still apply. Older
events cannot regress status; paid can only become reversed, and reversed is final.
Callbacks never persist card, customer or full provider payloads. Browser returns
have no authority to mark a payment paid. Test/sandbox success cannot mark paid.

## Official documentation checked 2026-11-02

- [Monobank acquiring](https://api.monobank.ua/docs/acquiring.html): invoice create/status,
  webhook ECDSA/SHA256, merchant public key.
- [LiqPay checkout](https://www.liqpay.ua/doc/api/internet_acquiring/checkout): hosted POST,
  current API version 7 and SHA3-256 signature specification.
- [LiqPay callback](https://www.liqpay.ua/doc/api/callback): signature, merchant/reference,
  amount/currency and status fields. Some legacy snippets still use SHA1; this
  implementation follows the page's current SHA3-256 normative specification.
- [LiqPay status](https://www.liqpay.ua/doc/api/information/status_payment): signed
  server-to-server status requests, version 7.

Run `npm test -- src/modules/payments` for crypto/provider boundary tests and real
disposable PostgreSQL concurrency, idempotency, mismatched callbacks, out-of-order
events, test/COD states and transaction failure tests. No live charges are made.
