CREATE TABLE admin_order_fulfillment (
  order_id UUID PRIMARY KEY REFERENCES orders(id),
  status TEXT NOT NULL CHECK (status IN ('new', 'processing', 'ready', 'shipped', 'delivered', 'cancelled', 'returned')),
  tracking_number VARCHAR(40) CHECK (tracking_number ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,39}$'),
  CHECK (status NOT IN ('shipped', 'delivered', 'returned') OR tracking_number IS NOT NULL)
);

CREATE INDEX orders_admin_created_at_idx ON orders (created_at DESC, id DESC);
