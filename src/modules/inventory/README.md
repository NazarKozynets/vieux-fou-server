# Inventory

The authenticated owner reads each color's positions at `GET /api/admin/inventory/:productId`.
Each position has `size`, `physical`, `reserved`, `available`, and `version`. An unset
physical count starts at `null`. `PATCH /api/admin/inventory/:productId/:size` accepts a
physical count including held units and the version last read. A stale version returns 409.
Reservations, releases, shipment and return receipts also advance the position version.

Checkout reserves receipt lines by exact product ID and size. PostgreSQL locks catalog and
stock rows in a consistent order and commits all lines together. Cash-on-delivery reservations
commit with the receipt and payment record. Online reservations commit with the payment
record before the provider call. The `stock_availability` view exposes current active sizes
and closes buying when physical stock is unset, exhausted, or below reservations.

Migration `008_inventory.sql` carries forward exact unshipped paid, COD and unsettled
production payment commitments. A size of a known variant stays reserved even when the
catalog currently hides it. Already shipped orders are excluded from backfill. Unknown
historical product identities need owner review before dispatch and stay blocked if a
matching catalog entry reappears before the commitment ends. The migration leaves every
physical count unset so the warehouse can count units, including those already held.

Shipping consumes the matching reservation and physical units together. Accepted sellable
returns increment existing physical stock. For a legacy line with an unset count, enter a
count excluding the newly received units before accepting them. A position already counted
can accept a matching return after its size is removed from the public catalog.

Inventory mutations send catalog invalidations in the same transaction and create owner
notifications when a position first sells out or falls below its reserved quantity.
