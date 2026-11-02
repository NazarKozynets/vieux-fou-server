# Orders

**Owns:** requested-line normalization, authoritative pricing/shipping, customer normalization, saved receipts and idempotent creation. Checkout remains a demo without payment or delivery integration.

The HTTP DTO validates transport shape. `CreateOrderUseCase` reads catalog facts and calls `OrdersRepository`; controllers never coordinate writes. `OrderIdentity` isolates UUID/hash generation. Plain domain functions own line merging/quantity limits and shipping.

For a new request, normalize variants, read current products, validate sizes, calculate totals, then call `saveOnce`. Both adapters use the unique request ID plus `ON CONFLICT DO NOTHING`. The returned winner must match the submitted request before success is delivered.

For an existing request, compare normalized requested quantities/customer fields against its saved product snapshot. Do not require a current catalog lookup: the product/size may be removed, renamed or repriced, or the reader may be unavailable. Preserve the legacy JSON fingerprint shape and property order. Changed payloads conflict; retries return the identical saved receipt.

A receipt excludes customer contact/address data. Persistence stores receipt, customer and fingerprint as one complete record; failure must never return success or erase valid data. SQLite prepared statements live with one open connection. PostgreSQL uses parameterized queries and its existing pool.

Verify line merging, cumulative limits, changed customer/items, retry after product removal, concurrent winners, restart/replay and real database failures. Future payment, stock reservation or external delivery requires explicit transaction/effect ownership; do not hide it in repository hooks.
