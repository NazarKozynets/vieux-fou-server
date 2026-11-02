export const storeConfig = Object.freeze({
  currency: 'UAH' as const,
  shippingPrice: 150,
  freeShippingFrom: 5000,
});

export function calculateShipping(subtotal: number): number {
  return subtotal >= storeConfig.freeShippingFrom ? 0 : storeConfig.shippingPrice;
}
