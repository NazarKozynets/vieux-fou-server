CREATE TABLE inventory_positions (
  product_id TEXT NOT NULL REFERENCES catalog(id),
  size TEXT NOT NULL CHECK (size IN ('XS', 'S', 'M', 'L', 'XL')),
  physical INTEGER CHECK (physical >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  version BIGINT NOT NULL DEFAULT 0 CHECK (version >= 0),
  PRIMARY KEY (product_id, size)
);

CREATE TABLE inventory_reservations (
  order_id UUID NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL,
  size TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, product_id, size),
  FOREIGN KEY (product_id, size) REFERENCES inventory_positions(product_id, size)
);

CREATE TABLE inventory_returns (
  order_id UUID NOT NULL REFERENCES orders(id),
  request_id UUID NOT NULL,
  lines JSONB NOT NULL,
  PRIMARY KEY (order_id, request_id)
);

CREATE TABLE inventory_unmatched_legacy_lines (
  order_id UUID NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL,
  size TEXT NOT NULL,
  PRIMARY KEY (order_id, product_id, size)
);
CREATE INDEX inventory_unmatched_legacy_positions ON inventory_unmatched_legacy_lines (product_id, size);

ALTER TABLE checkout_payments ADD COLUMN closed_unpaid BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE checkout_payments ADD COLUMN paid_confirmed BOOLEAN NOT NULL DEFAULT false;
UPDATE checkout_payments SET paid_confirmed = true WHERE provider <> 'cod' AND status = 'paid' AND NOT test_mode;
ALTER TABLE checkout_payments ADD COLUMN expires_at TIMESTAMPTZ;
ALTER TABLE checkout_payments ADD COLUMN next_check_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX checkout_payments_stock_poll ON checkout_payments (next_check_at, order_id)
  WHERE provider <> 'cod' AND NOT closed_unpaid
    AND status IN ('creating', 'pending', 'failed', 'expired', 'reconciliation_required');

-- Catalog payloads predate JSONB and may contain escapes that PostgreSQL cannot decode.
CREATE FUNCTION catalog_sizes(payload TEXT) RETURNS JSONB
LANGUAGE SQL STABLE STRICT AS $$
  SELECT CASE WHEN jsonb_typeof(sizes) = 'array' THEN sizes ELSE '[]'::jsonb END
  FROM (SELECT CASE WHEN pg_input_is_valid(payload, 'jsonb') THEN payload::jsonb -> 'sizes' END AS sizes) AS catalog_payload;
$$;

CREATE VIEW stock_availability AS
SELECT c.id AS product_id, sizes.size,
  COALESCE(p.physical > p.reserved, false) AND NOT EXISTS (
    SELECT 1 FROM inventory_unmatched_legacy_lines AS unmatched
    WHERE unmatched.product_id = c.id AND unmatched.size = sizes.size
  ) AS available
FROM catalog AS c
CROSS JOIN LATERAL jsonb_array_elements_text(catalog_sizes(c.payload)) AS sizes(size)
LEFT JOIN inventory_positions AS p ON p.product_id = c.id AND p.size = sizes.size
WHERE c.active;

-- Older COD purchases may have committed before the client called the payment endpoint.
INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode)
SELECT id, 'vf_' || id, 'cod', (receipt->>'total')::bigint * 100, 'cod_due', false
FROM orders
WHERE receipt->>'status' = 'placed' AND receipt->>'paymentMethod' = 'cod'
  AND receipt->>'total' ~ '^[1-9][0-9]{0,12}$'
ON CONFLICT (order_id) DO NOTHING;

CREATE TEMPORARY TABLE inventory_legacy_commitments ON COMMIT DROP AS
SELECT o.id AS order_id, line->>'productId' AS product_id, line->>'size' AS size,
  SUM((line->>'quantity')::integer)::integer AS quantity, c.id IS NOT NULL AS matched
FROM orders AS o
JOIN checkout_payments AS payment ON payment.order_id = o.id
LEFT JOIN admin_order_fulfillment AS f ON f.order_id = o.id
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.receipt->'items') = 'array'
  THEN o.receipt->'items' ELSE '[]'::jsonb END) AS lines(line)
LEFT JOIN catalog AS c ON c.id = line->>'productId'
WHERE o.receipt->>'status' = 'placed'
  AND line->>'productId' IS NOT NULL
  AND line->>'size' IN ('XS', 'S', 'M', 'L', 'XL')
  AND line->>'quantity' ~ '^([1-9]|10)$'
  AND (
    (payment.provider = 'cod' AND payment.status = 'cod_due'
      AND COALESCE(f.status, 'new') IN ('new', 'processing', 'ready'))
    OR (payment.provider <> 'cod' AND NOT payment.test_mode
      AND (
        (payment.status = 'paid' AND COALESCE(f.status, 'new') IN ('new', 'processing', 'ready'))
        OR (payment.status IN ('creating', 'pending', 'failed', 'expired', 'reconciliation_required')
          AND COALESCE(f.status, 'new') IN ('new', 'processing', 'ready', 'cancelled'))
      ))
  )
GROUP BY o.id, c.id, line->>'productId', line->>'size';

INSERT INTO inventory_positions (product_id, size, reserved)
SELECT product_id, size, SUM(quantity)::integer
FROM inventory_legacy_commitments
WHERE matched
GROUP BY product_id, size;

INSERT INTO inventory_reservations (order_id, product_id, size, quantity)
SELECT order_id, product_id, size, quantity FROM inventory_legacy_commitments WHERE matched;

-- Preserving these identities keeps reintroduced sizes closed while an unmapped order is open.
INSERT INTO inventory_unmatched_legacy_lines (order_id, product_id, size)
SELECT order_id, product_id, size FROM inventory_legacy_commitments WHERE NOT matched;
