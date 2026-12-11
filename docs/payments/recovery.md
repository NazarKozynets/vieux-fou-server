# Persistence, races and recovery

[Module entry](../../src/modules/payments/README.md). Detailed reference; read for this task only.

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
