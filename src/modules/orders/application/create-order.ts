import { BusinessError } from '../../../shared/domain/business-error';
import type { CatalogReader } from '../../catalog/application/catalog-reader';
import type { CreateOrderInput, StoredOrder } from '../domain/order';
import { normalizeOrderLines } from '../domain/normalize-order-lines';
import { calculateShipping } from '../domain/shipping-policy';
import type { OrdersRepository } from './orders-repository';
import type { OrderIdentity } from './order-identity';

export class CreateOrderUseCase {
  constructor(
    private readonly catalog: Pick<CatalogReader, 'findById'>,
    private readonly repository: OrdersRepository,
    private readonly identity: OrderIdentity,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async execute(input: CreateOrderInput) {
    if (!input.items.length || input.items.length > 20) throw new BusinessError('validation', 'В заказе должно быть от 1 до 20 позиций');
    const products = await Promise.all([...new Set(input.items.map((item) => item.productId))].map(async (id) => [id, await this.catalog.findById(id)] as const));
    const found = products.filter((entry): entry is readonly [string, NonNullable<typeof entry[1]>] => Boolean(entry[1]));
    const items = normalizeOrderLines(input.items, new Map(found));
    const customer = {
      name: input.customer.name.trim(), email: input.customer.email.trim().toLowerCase(),
      phone: input.customer.phone.trim(), city: input.customer.city.trim(), address: input.customer.address.trim(),
    };
    const fingerprint = this.identity.fingerprint(JSON.stringify({ items, customer }));
    const sameRequest = (order: StoredOrder) => {
      if (order.fingerprint !== fingerprint) throw new BusinessError('conflict', 'Заказ изменился. Повторите оформление');
      return order.receipt;
    };
    const existing = await this.repository.findByRequest(input.requestId);
    if (existing) return sameRequest(existing);

    const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const shipping = calculateShipping(subtotal);
    const id = this.identity.nextId();
    const saved = await this.repository.saveOnce({
      requestId: input.requestId, fingerprint, customer,
      receipt: {
        id, number: `VF-${id.slice(0, 8).toUpperCase()}`, subtotal, shipping, total: subtotal + shipping,
        currency: 'UAH', status: 'demo', items, createdAt: this.now(),
      },
    });
    return sameRequest(saved);
  }
}
