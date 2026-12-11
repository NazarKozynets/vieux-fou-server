# Admin orders

`AdminOrdersModule` provides owner-only order listing, detail, fulfillment and overview. The admin session guard applies no-store caching policy and requires the configured origin for writes. All reads use the live server records through the shared PostgreSQL pool.

## Listing and metrics

- `GET /api/admin/orders` sorts by creation time and UUID, newest first. Pages start at 1 and default to 25 rows. `q` searches the order number, exact order UUID, customer name, email, stored phone or tracking number. Search text is case-insensitive and punctuation is literal. `status` filters by warehouse stage. Orders without an admin fulfillment row appear as `new` with no tracking number, including legacy demo orders.
- `payment=paid` matches placed purchases with an actual production bank record currently marked `paid`. `payment=unpaid` includes every other case, including missing, pending, failed, expired, reversed, reconciliation-required, demo, test and COD payments. `paymentTestMode: true` identifies bank test records. Historical COD records may carry the bank test flag and still count as due. Without any payment record the status is `none` and `paymentTestMode` is `false`.
- `GET /api/admin/overview` covers all time. `orderCount` counts placed purchases without a bank test record, including cancelled and returned purchases. `paidOrderCount` and `paidTotal` exclude cancelled and returned orders and count only confirmed production bank payments. `paidTotal` sums saved order totals in UAH. `toShipCount` counts orders currently `ready` with confirmed production payment or a COD record in `cod_due`.
- `GET /api/admin/orders/:id` includes the saved receipt and customer contact fields. The list includes only the customer's name. Detail and list omit private order capabilities, fingerprints and payment references, invoice identifiers, and checkout data.

## Fulfillment

| Current status          | Available transitions     |
| ----------------------- | ------------------------- |
| `new`                   | `processing`, `cancelled` |
| `processing`            | `ready`, `cancelled`      |
| `ready`                 | `shipped`, `cancelled`    |
| `shipped`               | `delivered`, `returned`   |
| `delivered`             | `returned`                |
| `cancelled`, `returned` | Terminal                  |

`PATCH /api/admin/orders/:id` accepts `status`, `trackingNumber`, or both. A tracking number can contain up to 40 ASCII letters, digits and hyphens and must begin with a letter or digit. Pass `null` to clear it before shipment. Tracking may be corrected through `shipped`. Shipping requires a tracking number and a placed purchase with a confirmed production bank payment or a `cod_due` payment row. Cancelled, delivered and returned orders keep their tracking value. A repeated status or tracking value is idempotent. Forbidden transitions return `409` and leave both fields intact.

The migration stores fulfillment separately. A transaction locks the parent row to serialize owner updates, including the first edit. When dispatching, it also locks the payment row until the fulfillment transaction finishes. Fulfillment writes never alter saved order snapshots or payment records. Cancellation and return record warehouse decisions. Any financial refund or reconciliation follows the payment provider's process.
