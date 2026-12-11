# Configuration

[Module entry](../../src/modules/payments/README.md). Detailed reference; read for this task only.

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

Application default for `PAYMENT_TEST_MODE` is false; the local Compose templates default it to true. Set it explicitly for the chosen deployment, using the corresponding provider credentials.
