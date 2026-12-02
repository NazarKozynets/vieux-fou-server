import { BusinessError } from '../../../shared/domain/business-error';
import type { OrderReceipt } from '../domain/order';
import type { OrdersRepository } from './orders-repository';

export class GetOrderReceiptUseCase {
  constructor(private readonly orders: Pick<OrdersRepository, 'findByRequest'>) {}

  async execute(requestId: string): Promise<OrderReceipt> {
    const order = await this.orders.findByRequest(requestId);
    if (!order) {
      throw new BusinessError('not_found', 'Order not found');
    }
    // The private request capability restores only the public saved receipt,
    // never the customer record, even after the original HTTP response was lost.
    return order.receipt;
  }
}
