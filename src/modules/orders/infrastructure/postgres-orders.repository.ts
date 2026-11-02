import type { Pool } from 'pg';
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
  async findByRequest(requestId: string): Promise<StoredOrder | undefined> {
    const result = await this.pool.query<OrderRow>(
      'SELECT request_id, fingerprint, receipt, customer FROM orders WHERE request_id = $1',
      [requestId],
    );
    return result.rows[0] && mapRow(result.rows[0]);
  }

  async saveOnce(order: StoredOrder): Promise<StoredOrder> {
    const result = await this.pool.query<OrderRow>(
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
      : await this.findByRequest(order.requestId);
    if (!saved) {
      throw new Error('Persisted order could not be read');
    }
    return saved;
  }
}
