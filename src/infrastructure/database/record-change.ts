import type { PoolClient } from 'pg';

export const CHANGE_CHANNEL = 'vieux_fou_changes';

export type RealtimeEvent = 'catalog.changed' | 'orders.changed' | 'notifications.changed';

type Change = {
  type: 'catalog.changed' | 'orders.changed';
  notification?: {
    key: string;
    kind: string;
    title: string;
    message: string;
    orderId?: string;
    productId?: string;
  };
};

export async function notifyChange(
  client: Pick<PoolClient, 'query'>,
  type: RealtimeEvent,
): Promise<void> {
  // PostgreSQL channels are database-wide. Filter signals to the writer's schema.
  await client.query(
    `SELECT pg_notify($1, json_build_object('schema', current_schema(), 'type', $2::text)::text)`,
    [CHANGE_CHANNEL, type],
  );
}

/** Call with the same PostgreSQL transaction that commits the underlying change. */
export async function recordChange(
  client: Pick<PoolClient, 'query'>,
  change: Change,
): Promise<void> {
  if (change.notification) {
    const { key, kind, title, message, orderId, productId } = change.notification;
    const inserted = await client.query(
      `INSERT INTO admin_notifications (dedup_key, kind, title, message, order_id, product_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (dedup_key) DO NOTHING`,
      [key, kind, title, message, orderId ?? null, productId ?? null],
    );
    if (inserted.rowCount) {
      await notifyChange(client, 'notifications.changed');
    }
  }
  await notifyChange(client, change.type);
}
