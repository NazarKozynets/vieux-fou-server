# Payments

Owns bank-hosted checkout sessions and payment truth. Orders owns the saved total,
currency, selected payment method and country. Its public `PAYABLE_ORDER_READER`
supplies only those fields plus order/request IDs; payment code cannot read customer
contacts. Legacy orders without an explicit supported payment method cannot be charged.

`Payments` orchestrates the framework-free reader/repository/gateway ports. HTTP
controllers validate transport and delegate. Bank crypto/HTTP and the PostgreSQL
adapter remain outside application/domain. The module shares `DatabaseModule`'s
pool and owns `checkout_payments`, added by `003_checkout_payments.sql`.

## Task references

| Task                                              | Read                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Credentials, HTTPS, test mode                     | [Configuration](../../../docs/payments/configuration.md), [activation](../../../docs/checkout-activation.md) |
| Routes, raw/form signatures, request capability   | [HTTP and callbacks](../../../docs/payments/http-and-callbacks.md)                                           |
| Invoice races, ambiguous outcomes, reconciliation | [Persistence and recovery](../../../docs/payments/recovery.md)                                               |
| Provider specification history                    | [Dated references](../../../docs/payments/provider-references.md)                                            |

## Invariants for every change

- Read the amount from the saved order; `placed` is not `paid` and COD remains due.
- Apply the bank test-mode flag to bank sessions only. Cash on delivery remains a real order when bank sandbox mode is active.
- Reserve once before contacting a bank. Unknown outcomes never authorize a new invoice.
- Authenticate callbacks and bind invoice, merchant, reference, amount and currency to bank truth.
- Browser returns, test/sandbox responses and browser storage never establish payment.
- Keep the private request UUID out of URLs/logs/analytics; do not persist card/contact payloads.
- Verify with `npm test -- src/modules/payments` and compiled `npm run test:checkout` on disposable PostgreSQL. Fixture success is not live activation.
