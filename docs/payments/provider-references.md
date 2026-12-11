# Official documentation checked 2026-11-02

[Module entry](../../src/modules/payments/README.md). Detailed reference; read for this task only.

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
