# Orders

**Owns:** requested-line normalization, authoritative pricing/shipping, customer normalization, saved receipts and idempotent creation. New checkout saves a `placed` order with a verified Ukrainian destination and selected payment method. Payments owns bank-confirmed payment state; legacy requests without checkout fields remain demo-compatible.

The HTTP DTO validates transport shape. `CreateOrderUseCase` reads catalog facts and calls `OrdersRepository`; controllers never coordinate writes. `OrderIdentity` isolates UUID/hash generation. Plain domain functions own line merging/quantity limits and shipping.

For a new request, normalize variants, read current products, validate sizes, calculate totals, then call `saveOnce`. The PostgreSQL adapter uses the unique request ID plus `ON CONFLICT DO NOTHING`. The returned winner must match the submitted request before success is delivered.

For an existing request, compare normalized requested quantities/customer fields against its saved product snapshot. Do not require a current catalog lookup: the product/size may be removed, renamed or repriced, or the reader may be unavailable. Preserve the legacy JSON fingerprint shape and property order. Changed payloads conflict; retries return the identical saved receipt.

A receipt excludes customer contact/address data. Persistence stores receipt, customer and fingerprint as one complete record; failure must never return success or erase valid data. PostgreSQL uses parameterized queries and the shared pool. Preserve stored fingerprints when importing legacy data.

For cash on delivery, the PostgreSQL adapter inserts the winning receipt, reserves every
line, registers `cod_due`, and records the owner notification in one transaction. Online
checkout saves the receipt first. The payment adapter reserves stock before the first
bank request. All checkout retries compare against the original saved receipt. See
[inventory](../inventory/README.md) and [payments](../payments/README.md).

Verify line merging, cumulative limits, changed customer/items, retry after product removal,
concurrent winners, restart/replay and real database failures.

Purchase checkout supplies both paymentMethod and delivery IDs. Resolve an active
courier branch before saving; replace client city/address labels with authoritative
facts. Fingerprints include the payment method and destination IDs only for new
checkout requests, preserving the legacy canonical property order. Saved replay
uses its own product/destination snapshot, including when providers are offline.
The receipt status is placed, never proof of payment. Orders expose only a narrow
payable view for payment orchestration, without contact data or legacy demo rows.
The private-request receipt lookup returns only the saved receipt and never creates
an order; it supports recovery when the original create response was lost.
