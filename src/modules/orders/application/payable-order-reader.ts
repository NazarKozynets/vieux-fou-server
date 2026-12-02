import type {
  PayableOrder,
  PayableOrderReader,
} from '../../payments/application/payable-order-reader';
import type { OrdersRepository } from './orders-repository';

/** Narrow capability view: contact data and legacy demo orders never reach banks. */
export class SavedPayableOrderReader implements PayableOrderReader {
  constructor(private readonly orders: Pick<OrdersRepository, 'findByRequest'>) {}

  async findByRequest(requestId: string): Promise<PayableOrder | undefined> {
    const order = await this.orders.findByRequest(requestId);
    if (
      !order ||
      order.receipt.status !== 'placed' ||
      !order.receipt.paymentMethod ||
      !order.receipt.delivery
    ) {
      return undefined;
    }
    return {
      id: order.receipt.id,
      requestId: order.requestId,
      total: order.receipt.total,
      currency: order.receipt.currency,
      paymentMethod: order.receipt.paymentMethod,
      country: order.receipt.delivery.country,
    };
  }
}
