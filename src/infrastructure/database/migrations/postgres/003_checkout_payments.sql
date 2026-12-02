CREATE TABLE IF NOT EXISTS checkout_payments (
  order_id UUID PRIMARY KEY REFERENCES orders(id),
  reference TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('monobank', 'liqpay', 'cod')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'UAH' CHECK (currency = 'UAH'),
  status TEXT NOT NULL CHECK (status IN ('creating', 'pending', 'paid', 'failed', 'expired', 'reversed', 'reconciliation_required', 'cod_due')),
  provider_id TEXT,
  checkout JSONB,
  provider_time BIGINT NOT NULL DEFAULT 0,
  test_mode BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_id)
);
