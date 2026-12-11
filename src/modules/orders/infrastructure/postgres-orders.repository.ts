import type { Pool, PoolClient } from 'pg';
import { recordChange } from '../../../infrastructure/database/record-change';
import { inventoryTransaction } from '../../inventory/infrastructure/inventory-transaction';
import { reserveStock } from '../../inventory/infrastructure/postgres-inventory';
import { toMinorUnits } from '../../payments/domain/payment';
import type { OrdersRepository } from '../application/orders-repository';
import type { StoredOrder } from '../domain/order';

interface OrderRow {
  request_id: string;
  fingerprint: string;
  receipt: StoredOrder['receipt'];
  customer: StoredOrder['customer'];
}
function mapRow(row: OrderRow): StoredOrder {
  return {
    requestId: row.request_id,
    fingerprint: row.fingerprint,
    receipt: row.receipt,
    customer: row.customer,
  };
}
export class PostgresOrdersRepository implements OrdersRepository {
  constructor(private readonly pool: Pool) {}
  async findByRequest(
    requestId: string,
    connection: Pool | PoolClient = this.pool,
  ): Promise<StoredOrder | undefined> {
    const result = await connection.query<OrderRow>(
      'SELECT request_id, fingerprint, receipt, customer FROM orders WHERE request_id = $1',
      [requestId],
    );
    return result.rows[0] && mapRow(result.rows[0]);
  }

  async saveOnce(order: StoredOrder): Promise<StoredOrder> {
    if (order.receipt.status === 'demo') {
      return (await this.insert(order, this.pool)).saved;
    }
    return inventoryTransaction(this.pool, async (client) => {
      const { saved, inserted } = await this.insert(order, client);
      const { id, number, items, paymentMethod, total } = saved.receipt;
      if (!inserted) {
        return saved;
      }
      if (paymentMethod === 'cod') {
        await reserveStock(client, id, items);
        await client.query(
          `INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode)
           VALUES ($1, $2, 'cod', $3, 'cod_due', false)`,
          [id, `vf_${id}`, toMinorUnits(total)],
        );
      }
      await recordChange(client, {
        type: 'orders.changed',
        notification: {
          key: `order.created:${id}`,
          kind: 'order.created',
          title: 'Нове замовлення',
          message: number,
          orderId: id,
        },
      });
      return saved;
    });
  }

  private async insert(order: StoredOrder, connection: Pool | PoolClient) {
    const result = await connection.query<OrderRow>(
      'INSERT INTO orders (id, request_id, fingerprint, receipt, customer, created_at) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6) ON CONFLICT(request_id) DO NOTHING RETURNING request_id, fingerprint, receipt, customer',
      [
        order.receipt.id,
        order.requestId,
        order.fingerprint,
        JSON.stringify(order.receipt),
        JSON.stringify(order.customer),
        order.receipt.createdAt,
      ],
    );
    const saved = result.rows[0]
      ? mapRow(result.rows[0])
      : await this.findByRequest(order.requestId, connection);
    if (!saved) {
      throw new Error('Persisted order could not be read');
    }
    return { saved, inserted: Boolean(result.rows[0]) };
  }
}
