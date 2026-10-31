import { BusinessError } from '../../../shared/domain/business-error';
import type { Product } from '../../catalog/domain/product';
import type { CartItem, OrderLine } from './order';

export function normalizeOrderLines(input: CartItem[], products: ReadonlyMap<string, Product>): OrderLine[] {
  if (!input.length || input.length > 20) throw new BusinessError('validation', 'В заказе должно быть от 1 до 20 позиций');
  const lines = new Map<string, OrderLine>();
  for (const item of input) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) {
      throw new BusinessError('validation', 'Количество должно быть от 1 до 10');
    }
    const product = products.get(item.productId);
    if (!product) throw new BusinessError('not_found', 'Вещь не найдена');
    if (!product.sizes.includes(item.size)) throw new BusinessError('validation', 'Этот размер недоступен');
    const key = `${product.id}:${item.size}`;
    const quantity = (lines.get(key)?.quantity ?? 0) + item.quantity;
    if (quantity > 10) throw new BusinessError('validation', 'Не более 10 вещей одного размера');
    // Property order is intentionally stable: existing SQLite request fingerprints use this JSON shape.
    lines.set(key, { productId: product.id, name: product.name, size: item.size, quantity, unitPrice: product.price });
  }
  return [...lines.values()].sort((a, b) => `${a.productId}:${a.size}`.localeCompare(`${b.productId}:${b.size}`));
}
