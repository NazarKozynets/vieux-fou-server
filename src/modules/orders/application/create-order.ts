import { BusinessError } from '../../../shared/domain/business-error';
import type { CatalogReader } from '../../catalog/application/catalog-reader';
import type {
  CartItem,
  CreateOrderInput,
  Customer,
  OrderReceipt,
  StoredOrder,
} from '../domain/order';
import type { DeliverySelection, DeliverySnapshot } from '../../delivery/domain/delivery';
import { normalizeOrderLines, normalizeRequestedLines } from '../domain/normalize-order-lines';
import { calculateShipping } from '../domain/shipping-policy';
import type { OrdersRepository } from './orders-repository';
import type { OrderIdentity } from './order-identity';

export class CreateOrderUseCase {
  constructor(
    private readonly catalog: Pick<CatalogReader, 'findById'>,
    private readonly repository: OrdersRepository,
    private readonly identity: OrderIdentity,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly deliveryResolver?: {
      execute(selection: DeliverySelection): Promise<DeliverySnapshot>;
    },
  ) {}

  async execute(input: CreateOrderInput): Promise<OrderReceipt> {
    const hasCheckout = input.paymentMethod !== undefined || input.delivery !== undefined;
    if (
      hasCheckout &&
      (!input.delivery ||
        !['monobank', 'liqpay', 'cod'].includes(input.paymentMethod ?? '') ||
        input.delivery.country !== 'UA')
    ) {
      throw new BusinessError('validation', 'Select payment and delivery within Ukraine');
    }
    const requested = normalizeRequestedLines(input.items);
    const submittedCustomer: Customer = {
      name: input.customer.name.trim(),
      email: input.customer.email.trim().toLowerCase(),
      phone: input.customer.phone.trim(),
      city: input.customer.city.trim(),
      address: input.customer.address.trim(),
    };
    const fingerprintFor = (items: readonly CartItem[], customer: Customer) =>
      this.identity.fingerprint(
        // Keep the legacy property order byte-for-byte; only new checkout requests
        // include their immutable bank and destination IDs in the fingerprint.
        JSON.stringify(
          hasCheckout
            ? {
                items,
                customer,
                paymentMethod: input.paymentMethod,
                delivery: {
                  country: input.delivery!.country,
                  carrier: input.delivery!.carrier,
                  cityId: input.delivery!.cityId,
                  branchId: input.delivery!.branchId,
                },
              }
            : { items, customer },
        ),
      );
    const sameRequest = (order: StoredOrder) => {
      // A retry is owned by the saved order, even if its catalog product was removed.
      const savedLines = new Map(
        order.receipt.items.map((line) => [`${line.productId}:${line.size}`, line]),
      );
      const replayedItems = requested.map((item) => {
        const savedLine = savedLines.get(`${item.productId}:${item.size}`);
        return savedLine
          ? {
              productId: item.productId,
              name: savedLine.name,
              size: item.size,
              quantity: item.quantity,
              unitPrice: savedLine.unitPrice,
            }
          : item;
      });
      const destination = order.receipt.delivery;
      const customer =
        hasCheckout && destination
          ? {
              ...submittedCustomer,
              city: destination.cityName,
              address: destination.address,
            }
          : submittedCustomer;
      const replayedFingerprint = fingerprintFor(replayedItems, customer);
      if (order.fingerprint !== replayedFingerprint) {
        throw new BusinessError('conflict', 'Заказ изменился. Повторите оформление');
      }
      return order.receipt;
    };
    const existing = await this.repository.findByRequest(input.requestId);
    if (existing) {
      return sameRequest(existing);
    }

    let delivery: DeliverySnapshot | undefined;
    if (input.delivery) {
      if (!this.deliveryResolver) {
        throw new BusinessError('unavailable', 'Delivery service is temporarily unavailable');
      }
      delivery = await this.deliveryResolver.execute(input.delivery);
    }
    const customer = delivery
      ? {
          ...submittedCustomer,
          city: delivery.cityName,
          address: delivery.address,
        }
      : submittedCustomer;

    const products = await Promise.all(
      [...new Set(requested.map((item) => item.productId))].map(
        async (id) => [id, await this.catalog.findById(id)] as const,
      ),
    );
    const found = products.filter(
      (entry): entry is readonly [string, NonNullable<(typeof entry)[1]>] => Boolean(entry[1]),
    );
    const items = normalizeOrderLines(requested, new Map(found));
    const fingerprint = fingerprintFor(items, customer);

    const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const shipping = calculateShipping(subtotal);
    const id = this.identity.nextId();
    const saved = await this.repository.saveOnce({
      requestId: input.requestId,
      fingerprint,
      customer,
      receipt: {
        id,
        number: `VF-${id.slice(0, 8).toUpperCase()}`,
        subtotal,
        shipping,
        total: subtotal + shipping,
        currency: 'UAH',
        status: hasCheckout ? 'placed' : 'demo',
        ...(delivery ? { delivery, paymentMethod: input.paymentMethod } : {}),
        items,
        createdAt: this.now(),
      },
    });
    return sameRequest(saved);
  }
}
