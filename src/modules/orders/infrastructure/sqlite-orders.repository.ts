import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { OrdersRepository } from '../application/orders-repository';
import type { StoredOrder } from '../domain/order';

export class SqliteOrdersRepository implements OrdersRepository {
  private readonly find: StatementSync;
  private readonly insert: StatementSync;

  constructor(database: DatabaseSync) {
    // Statements live with their connection; avoid compiling the same SQL on each request.
    this.find = database.prepare(
      'SELECT request_id, fingerprint, receipt, customer FROM orders WHERE request_id = ?',
    );
    this.insert = database.prepare(
      'INSERT INTO orders (id, request_id, fingerprint, receipt, customer, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(request_id) DO NOTHING',
    );
  }

  async findByRequest(requestId: string): Promise<StoredOrder | undefined> {
    const row = this.find.get(requestId);
    if (!row) {
      return undefined;
    }
    return {
      requestId: String(row.request_id),
      fingerprint: String(row.fingerprint),
      receipt: JSON.parse(String(row.receipt)),
      customer: JSON.parse(String(row.customer)),
    };
  }

  async saveOnce(order: StoredOrder): Promise<StoredOrder> {
    this.insert.run(
      order.receipt.id,
      order.requestId,
      order.fingerprint,
      JSON.stringify(order.receipt),
      JSON.stringify(order.customer),
      order.receipt.createdAt,
    );
    const saved = await this.findByRequest(order.requestId);
    if (!saved) {
      throw new Error('Persisted order could not be read');
    }
    return saved;
  }
}
