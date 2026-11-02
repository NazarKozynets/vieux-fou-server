import { BusinessError } from '../../../shared/domain/business-error';
import type { Product } from '../../catalog/domain/product';
import type { CartItem, OrderLine } from './order';

export function normalizeRequestedLines(input: readonly CartItem[]): CartItem[] {
  if (!input.length || input.length > 20) {
    throw new BusinessError('validation', 'В заказе должно быть от 1 до 20 позиций');
  }
  const lines = new Map<string, CartItem>();
  for (const item of input) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) {
      throw new BusinessError('validation', 'Количество должно быть от 1 до 10');
    }
    const key = `${item.productId}:${item.size}`;
    const quantity = (lines.get(key)?.quantity ?? 0) + item.quantity;
    if (quantity > 10) {
      throw new BusinessError('validation', 'Не более 10 вещей одного размера');
    }
    lines.set(key, { productId: item.productId, size: item.size, quantity });
  }
  return [...lines.values()].sort((a, b) =>
    `${a.productId}:${a.size}`.localeCompare(`${b.productId}:${b.size}`),
  );
}

export function normalizeOrderLines(
  input: readonly CartItem[],
  products: ReadonlyMap<string, Product>,
): OrderLine[] {
  return normalizeRequestedLines(input).map((item) => {
    const product = products.get(item.productId);
    if (!product) {
      throw new BusinessError('not_found', 'Вещь не найдена');
    }
    if (!product.sizes.includes(item.size)) {
      throw new BusinessError('validation', 'Этот размер недоступен');
    }
    // Legacy fingerprints hash this exact property order; never replace it with a spread.
    return {
      productId: product.id,
      name: product.name,
      size: item.size,
      quantity: item.quantity,
      unitPrice: product.price,
    };
  });
}
