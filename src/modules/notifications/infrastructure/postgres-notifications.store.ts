import type { Pool } from 'pg';
import { notifyChange } from '../../../infrastructure/database/record-change';
import { BusinessError } from '../../../shared/domain/business-error';
import type {
  Notification,
  NotificationPage,
  NotificationQuery,
  NotificationsStore,
} from '../application/notifications-store';

interface NotificationRow {
  id: string;
  kind: Notification['kind'];
  title: string;
  message: string;
  created_at: Date;
  read_at: Date | null;
  order_id: string | null;
  product_id: string | null;
}

function mapNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    message: row.message,
    createdAt: row.created_at.toISOString(),
    readAt: row.read_at?.toISOString() ?? null,
    ...(row.order_id === null ? {} : { orderId: row.order_id }),
    ...(row.product_id === null ? {} : { productId: row.product_id }),
  };
}

export class PostgresNotificationsStore implements NotificationsStore {
  constructor(private readonly pool: Pool) {}

  async list({
    q,
    kind,
    read,
    sort,
    page,
    pageSize,
  }: NotificationQuery): Promise<NotificationPage> {
    const direction = sort === 'oldest' ? 'ASC' : 'DESC';
    type Result = { total: string; unread_count: string } & (NotificationRow | { id: null });
    // All counts and rows come from one snapshot, including on a page past the end.
    const result = await this.pool.query<Result>(
      `WITH matching AS (
        SELECT id, created_at FROM admin_notifications
        WHERE ($1::text = '' OR EXISTS (
          SELECT 1 FROM unnest(ARRAY[title, message, order_id, product_id]) AS searchable(value)
          WHERE strpos(lower(searchable.value COLLATE pg_catalog.pg_c_utf8),
            lower($1 COLLATE pg_catalog.pg_c_utf8)) > 0
        )) AND ($2::text IS NULL OR kind = $2)
          AND ($3::text IS NULL OR (read_at IS NULL) = ($3 = 'unread'))
      )
      SELECT (SELECT count(*) FROM matching) AS total,
        (SELECT count(*) FROM admin_notifications WHERE read_at IS NULL) AS unread_count,
        item.id, item.kind, item.title, item.message, item.created_at, item.read_at,
        item.order_id, item.product_id
      FROM (SELECT 1) AS counts
      LEFT JOIN LATERAL (
        SELECT n.* FROM admin_notifications AS n
        JOIN (SELECT id FROM matching ORDER BY created_at ${direction}, id ${direction}
              LIMIT $4 OFFSET $5) AS page_ids ON page_ids.id = n.id
      ) AS item ON true
      ORDER BY item.created_at ${direction}, item.id ${direction}`,
      [q ?? '', kind ?? null, read ?? null, pageSize, (page - 1) * pageSize],
    );

    return {
      items: result.rows.flatMap((row) => (row.id === null ? [] : [mapNotification(row)])),
      total: Number(result.rows[0].total),
      page,
      pageSize,
      unreadCount: Number(result.rows[0].unread_count),
    };
  }

  async markRead(id: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE admin_notifications SET read_at = statement_timestamp()
         WHERE id = $1 AND read_at IS NULL`,
        [id],
      );
      if (updated.rowCount) {
        await notifyChange(client, 'notifications.changed');
      } else if (
        !(await client.query('SELECT id FROM admin_notifications WHERE id = $1', [id])).rowCount
      ) {
        throw new BusinessError('not_found', 'Notification not found');
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
