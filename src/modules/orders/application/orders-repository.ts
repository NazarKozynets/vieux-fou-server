import type { StoredOrder } from '../domain/order';

export interface OrdersRepository {
  findByRequest(requestId: string): Promise<StoredOrder | undefined>;
  /** Atomically saves a complete order or returns the previously saved winner for this request ID. */
  saveOnce(order: StoredOrder): Promise<StoredOrder>;
}
