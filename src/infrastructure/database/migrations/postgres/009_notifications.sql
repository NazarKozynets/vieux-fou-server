CREATE TABLE admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedup_key TEXT NOT NULL UNIQUE CHECK (dedup_key <> ''),
  kind TEXT NOT NULL CHECK (kind IN (
    'order.created', 'payment.paid', 'payment.review', 'order.cancelled',
    'order.returned', 'stock.sold_out', 'stock.shortage'
  )),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  read_at TIMESTAMPTZ,
  order_id TEXT,
  product_id TEXT
);

CREATE INDEX admin_notifications_created_at_idx ON admin_notifications (created_at, id);
CREATE INDEX admin_notifications_kind_created_at_idx ON admin_notifications (kind, created_at, id);
CREATE INDEX admin_notifications_unread_idx ON admin_notifications (created_at, id) WHERE read_at IS NULL;

-- Logouts take effect across API processes without broadcasting a session identifier.
CREATE FUNCTION notify_admin_sessions_changed() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('vieux_fou_changes', json_build_object('schema', TG_TABLE_SCHEMA, 'type', 'admin.sessions.changed')::text);
  RETURN NULL;
END
$$;

CREATE TRIGGER admin_sessions_changed
AFTER UPDATE OR DELETE ON admin_sessions
FOR EACH STATEMENT EXECUTE FUNCTION notify_admin_sessions_changed();
