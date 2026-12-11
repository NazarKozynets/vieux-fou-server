# Shop launch roadmap

Updated 2026-12-11 for `codex/main-site`. This is the authoritative cross-application plan. All unchecked tasks below remain open; implementation, fixture verification and live acceptance are separate states. [Frontend ownership](https://github.com/NazarKozynets/vieux-fou-web/blob/main/docs/roadmap.md).

## Existing foundation

Catalog/config reads, wishlist/bag, Ukrainian/English UI, saved-order replay and recovery, PostgreSQL persistence, bank-hosted monobank/LiqPay checkout, signed callback reconciliation, Ukrainian carrier directory adapters and COD are implemented. The owner CRM manages catalog, inventory and fulfillment. Checkout reserves stock by color and size, and both applications receive availability updates. Carrier labels are created manually. Newsletter stores consent/email only. Buyer order history is local to the browser.

The 2026-12-11 readiness check passed 161 client and 77 server tests, static checks, temporary builds, API freshness and compiled HTTP/PostgreSQL checks. Bank/carrier responses were fixtures. This does not certify live providers, deployed capacity or completed automated source-security scanning.

## Launch work, in dependency order

- [ ] **L1 — Sellable catalog and availability.** Model and color editing, shared measurements, per-size stock and transactional reservations are implemented. Enter final products, prices, images, care details, measurements and counted stock in CRM. Rehearse migration with existing orders and reconcile carried-over reservations before enabling sales. Unconfigured sizes stay closed to purchase. [Inventory and cutover](inventory.md).
- [ ] **L2 — Seller operations.** The «Туман» CRM supports owner sessions, catalog, physical counts, order tracking, fulfillment, cancellation and return inspection. Configure owner access and verify these workflows with the seller before launch. Follow the manual label and bank refund procedure. [CRM setup](admin-crm.md).
- [ ] **L3 — Provider activation.** Owner obtains chosen acquiring/carrier accounts; configure server-only secrets and public HTTPS callbacks/return. Follow [activation runbook](checkout-activation.md). Validate actual directory contracts and bank success/failure/late callbacks, reload and duplicate submissions; COD stays due. At least one working carrier is required for the current branch checkout. No real charge is authorized by this checklist.
- [ ] **L4 — Customer information and notifications.** The CRM stores and delivers owner notifications about orders, payments and stock. Add buyer delivery of order/payment notices with retries and duplicate suppression. Saved, paid and shipped states must be distinct, and messages must exclude private request capabilities. Publish seller/support contacts, delivery pricing/times, returns/refund process and privacy/data-request information in both locales.
- [ ] **L5 — Production operations.** Choose domain/hosting/TLS, secret delivery, ingress/proxy trust and rate limits. Configure database access, backups/retention and verified restore, error/uptime alerts, release/rollback procedure. Measure PostgreSQL latency/locking/resources and total pool connections for the chosen topology; no arbitrary RPS promise. Complete the previously blocked automated Standard security scans; reassess recorded tooling advisories using current evidence, without forced incompatible overrides.
- [ ] **L6 — Release acceptance.** Save/review current uncommitted storefront work, identify compatible client/server revisions and run current development checks. On staging verify desktop/mobile purchase, keyboard interaction, outage/retry/recovery, concurrent last-unit purchase, notification, shipment and cancellation/refund. Perform agreed live-provider acceptance before enabling sales. Record actual results and unresolved limits; do not mark this complete based on fixture tests.

## First collection

- [ ] **C1 — The Four Horseman banner.** Owner-requested first-collection name is exactly “The Four Horseman”; do not silently rename it. Reference: [four riders image](https://github.com/NazarKozynets/vieux-fou-web/blob/main/docs/design/references/four-horseman.png), supplied 2026-12-11. Four riders in a moonlit scene wearing VIEUX FOU pieces are the visual direction. Before implementation agree banner placement, desktop/mobile crops, readable collection title and destination/CTA. Retain a static accessible fallback, prevent layout shift, compress delivery assets and preserve the approved brand shell/single actor. The reference is not proof of final product appearance. This is planned, not a deployed banner.

## Growth after the purchase flow works

- [ ] **G1 — Recent-purchase feed.** Owner idea: “someone just bought this”. Use genuine confirmed purchase events, with agreed COD semantics, freshness and deduplication; do not invent buyers, purchases or “just now” timestamps. Exclude private identities, contacts and request IDs. Hide the feed when there are no eligible events; avoid obstructing checkout and respect reduced motion. Decide placement, cadence and event eligibility before implementation. Catalog, orders and payments retain their current ownership; no event bus/queue is implied.
- [ ] **G2 — Discovery and retention.** Product URLs with reliable direct entry/back behavior, metadata/link previews, sitemap/robots and product structured data; sales-funnel analytics without private capabilities; optional marketing delivery/unsubscribe and consent lifecycle. Keep marketing email separate from transactional notifications.

## Deferred and maintenance

3D fitting stays on `feat/prepared-try-on`; no preparation-service work or redesign is included. Introduce pagination/windowing only for measured catalog pressure. Continue enforcing saved snapshot replay, transport/persistence boundaries, write/body budgets and API freshness. Implementation designs and estimates follow the owner’s business decisions above, not assumptions in historical plans.
