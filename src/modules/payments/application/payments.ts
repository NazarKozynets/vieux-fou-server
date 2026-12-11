import { BusinessError } from '../../../shared/domain/business-error';
import type { PaymentProvider, PaymentRecord, PaymentSession } from '../domain/payment';
import { toMinorUnits } from '../domain/payment';
import type { PayableOrderReader } from './payable-order-reader';
import type { PaymentGateway, PaymentRepository } from './payment-ports';

export class Payments {
  private readonly callbacks = {
    monobank: new Map<string, Promise<void>>(),
    liqpay: new Map<string, Promise<void>>(),
  };

  constructor(
    private readonly orders: PayableOrderReader,
    private readonly repository: PaymentRepository,
    private readonly gateways: readonly PaymentGateway[],
    private readonly testMode: boolean,
  ) {}

  options(): { methods: { id: PaymentProvider; available: boolean }[] } {
    return {
      methods: [
        ...this.gateways.map((gateway) => ({ id: gateway.provider, available: gateway.available })),
        { id: 'cod', available: true },
      ],
    };
  }

  async session(requestId: string): Promise<PaymentSession> {
    const order = await this.order(requestId);
    const existing = await this.repository.find(order.id);
    if (existing) {
      if (existing.status === 'failed' || existing.status === 'expired') {
        return this.status(requestId);
      }
      return this.publicSession(existing);
    }
    const gateway = order.paymentMethod === 'cod' ? undefined : this.gateway(order.paymentMethod);
    if (gateway && !gateway.available) {
      throw new BusinessError('unavailable', 'This payment method is currently unavailable');
    }
    const reservation = await this.repository.reserve({
      orderId: order.id,
      reference: `vf_${order.id}`,
      amount: toMinorUnits(order.total),
      provider: order.paymentMethod,
      status: order.paymentMethod === 'cod' ? 'cod_due' : 'creating',
      providerTime: 0,
      testMode: order.paymentMethod !== 'cod' && this.testMode,
    });
    if (!reservation.acquired || !gateway) {
      return this.publicSession(reservation.record);
    }
    try {
      const created = await gateway.create(reservation.record);
      return this.publicSession(
        await this.repository.attach(order.id, created.providerId, created.checkout),
      );
    } catch {
      // An external request may have committed despite a timeout. Never create a second invoice.
      return this.publicSession(await this.repository.markUncertain(order.id));
    }
  }

  async status(requestId: string): Promise<PaymentSession> {
    const order = await this.order(requestId);
    const record = await this.repository.find(order.id);
    if (!record) {
      throw new BusinessError('not_found', 'Payment session has not been created');
    }
    if (record.status === 'creating' && record.createdAt && Date.now() - record.createdAt > 60000) {
      await this.repository.markUncertain(record.orderId);
    }
    if (record.provider !== 'cod' && record.status !== 'reversed') {
      const gateway = this.gateway(record.provider);
      if (gateway.available && (record.providerId || record.provider === 'liqpay')) {
        try {
          const event = await gateway.status(record);
          if (event) {
            await this.repository.reconcile(event);
          }
        } catch {
          // A read failure never changes payment truth or recreates an invoice.
        }
      }
    }
    const current = await this.repository.find(order.id);
    if (!current) {
      throw new Error('Payment session disappeared');
    }
    return this.publicSession(current);
  }

  async webhook(
    provider: 'monobank' | 'liqpay',
    input: { raw?: Uint8Array; signature: string; data?: string },
  ): Promise<void> {
    const active = this.callbacks[provider];
    const key = JSON.stringify({
      provider,
      signature: input.signature,
      data: input.data,
      raw: input.raw?.join(','),
    });
    const existing = active.get(key);
    if (existing) {
      return existing;
    }
    if (active.size >= 8) {
      throw new BusinessError('unavailable', 'Payment callback capacity temporarily exhausted');
    }
    // Hold the slot through commit: provider-only coalescing still duplicates database work.
    const pipeline = Promise.resolve()
      .then(async () => {
        const event = await this.gateway(provider).verifyWebhook(input);
        await this.repository.reconcile(event);
      })
      .finally(() => {
        active.delete(key);
      });
    active.set(key, pipeline);
    return pipeline;
  }

  private gateway(provider: Exclude<PaymentProvider, 'cod'>): PaymentGateway {
    const gateway = this.gateways.find((candidate) => candidate.provider === provider);
    if (!gateway) {
      throw new BusinessError('unavailable', 'Payment method unavailable');
    }
    return gateway;
  }

  private async order(requestId: string) {
    const order = await this.orders.findByRequest(requestId);
    if (!order) {
      throw new BusinessError('not_found', 'Payable order not found');
    }
    if (
      order.currency !== 'UAH' ||
      order.country !== 'UA' ||
      !['monobank', 'liqpay', 'cod'].includes(order.paymentMethod)
    ) {
      throw new BusinessError('conflict', 'Order is not eligible for this payment');
    }
    return order;
  }

  private publicSession(record: PaymentRecord): PaymentSession {
    return {
      status: record.status,
      provider: record.provider,
      ...(['pending', 'failed'].includes(record.status) && record.checkout
        ? { checkout: record.checkout }
        : {}),
    };
  }
}
