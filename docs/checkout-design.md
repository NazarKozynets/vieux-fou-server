# Payments and Ukrainian delivery

## Goal and scope

Replace the storefront's demo-only checkout with saved purchase orders, bank-hosted
payment and a searchable official branch directory for delivery within Ukraine.
Use monobank acquiring, PrivatBank through LiqPay, and cash on delivery. Foreign
Visa/Mastercard use the banks' supported acquiring flow; this is the implementation
assumption pending the owner's clarification, not a promise about every issuer.
No shipping labels, card-data collection, inventory reservation or unrelated fitting
service changes are included.

## Existing architecture and ownership

Keep the Nest transport → application → domain/ports → PostgreSQL adapters path.
Orders own prices, shipping policy, snapshots and request idempotency. Delivery owns
provider directory IDs, membership/availability validation and authoritative labels.
Payments own payment sessions, gateway signatures and bank-confirmed payment state.
All persistence shares DatabaseModule's pool and ordered additive migrations.

The demonstrated variation between two banks and two couriers justifies narrow
provider adapters. Keep these in the existing process; no event bus or extra service.
Bound provider requests/cache sizes, coalesce identical directory reads, and retain
timeouts. A directory outage must not stop replaying an already saved order.

## Data and contracts

New checkout requests add `paymentMethod` and `delivery` to POST `/orders`.
They must be supplied together. Delivery contains country UA, carrier, city and
branch IDs; the server resolves current official records before saving. Client
labels cannot select an unrelated or inactive branch. The saved receipt contains
the delivery snapshot and payment method with status `placed`, not `paid`.

Legacy requests and saved demo receipts retain their original fingerprint shape
and replay behavior. New fingerprints include immutable payment and destination
IDs; changing either under the same request ID is a conflict. Replays use saved
product and delivery facts rather than live provider availability.

POST payment session/status lookups require the existing random request UUID in
the request body. Treat it as a private capability; do not put it in logs, callback
URLs, analytics or public receipt fields. Return only payment state, provider and
bank handoff, never customer records. Card details stay on hosted bank pages.

Monobank webhooks require the signature over raw body bytes. LiqPay callbacks
require the documented current signature. Match saved identifiers, amounts,
currency and merchant context before recording a payment. Browser redirects never
confirm success. Duplicate/reordered callbacks cannot turn a confirmed payment
back into an unpaid one. Ambiguous invoice creation must not automatically create
a second chargeable invoice. COD remains due at receipt, not paid.

## Storefront

Reuse the cart drawer, native form controls, shared request activity and Ukrainian/
English dictionary. Search city, then branch by number/address/postcode; reset
downstream choices on parent changes and ignore stale responses. Explain unavailable
services without sample branches or fake successful payment. Keep cart clearing
dependent on a validated saved receipt. Persist only minimal receipt/payment resume
data in session storage, not entered customer contacts; allow return and retry.

## Configuration and verification

Merchant keys and courier credentials are server-only environment settings.
Without them providers remain unavailable. Real bank callbacks need reachable
HTTPS URLs, activated merchant accounts and provider-specific test/live setup.
No live charge is authorized or needed for implementation verification.

Use fixture bank signatures and directory responses, real disposable PostgreSQL
transactions/concurrency, production Nest HTTP tests, updated OpenAPI and client
generation, frontend behavior/a11y checks and independent code review. Run live
provider smoke checks only after the owner supplies configured test accounts.
