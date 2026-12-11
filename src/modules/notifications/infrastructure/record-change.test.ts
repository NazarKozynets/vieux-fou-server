import { Client } from 'pg';
import { expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { CHANGE_CHANNEL, recordChange } from '../../../infrastructure/database/record-change';

it('delivers committed invalidations and saves only one notification for a repeated key', async () => {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 1 });
  const listener = new Client({ connectionString: target.url });
  const writer = await database.pool.connect();
  const received: string[] = [];
  const change = {
    type: 'orders.changed',
    notification: {
      key: 'example-order:created',
      kind: 'order.created',
      title: 'Test order',
      message: 'A synthetic order was created',
      orderId: 'example-order',
    },
  } as const;

  try {
    await listener.connect();
    const { rows } = await listener.query('SELECT current_schema() AS schema');
    listener.on('notification', (event) => {
      const signal = JSON.parse(event.payload ?? '{}');
      if (signal.schema === rows[0].schema) {
        received.push(signal.type);
      }
    });
    await listener.query(`LISTEN ${CHANGE_CHANNEL}`);

    await writer.query('BEGIN');
    await recordChange(writer, change);
    await listener.query('SELECT 1');
    expect(received).toEqual([]);
    await writer.query('ROLLBACK');
    await listener.query('SELECT 1');
    expect(received).toEqual([]);
    expect((await writer.query('SELECT id FROM admin_notifications')).rowCount).toBe(0);

    await writer.query('BEGIN');
    await recordChange(writer, change);
    await writer.query('COMMIT');
    await expect.poll(() => received.slice()).toEqual(['notifications.changed', 'orders.changed']);

    await writer.query('BEGIN');
    await recordChange(writer, change);
    await writer.query('COMMIT');
    await expect.poll(() => received.slice(2)).toEqual(['orders.changed']);
    expect((await writer.query('SELECT kind, order_id FROM admin_notifications')).rows).toEqual([
      { kind: 'order.created', order_id: 'example-order' },
    ]);

    await writer.query(`DELETE FROM admin_sessions WHERE token_hash = $1`, ['a'.repeat(64)]);
    await writer.query(
      `INSERT INTO admin_sessions VALUES ($1, now() + interval '1 hour'), ($2, now() + interval '1 hour')`,
      ['a'.repeat(64), 'b'.repeat(64)],
    );
    await writer.query('BEGIN');
    await writer.query('DELETE FROM admin_sessions');
    await recordChange(writer, { type: 'catalog.changed' });
    await writer.query('COMMIT');
    await expect
      .poll(() => received.slice(3))
      .toEqual(['admin.sessions.changed', 'catalog.changed']);
  } finally {
    writer.release();
    await listener.end();
    await database.close();
    await target.close();
  }
});
