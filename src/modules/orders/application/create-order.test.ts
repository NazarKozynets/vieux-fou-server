import { describe, expect, it } from 'vitest';
import { CreateOrderUseCase } from './create-order';
import type { CreateOrderInput, StoredOrder } from '../domain/order';
import type { Product } from '../../catalog/domain/product';
import type { OrdersRepository } from './orders-repository';

const product: Product = {
  id: 'tee',
  slug: 'tee',
  name: 'Le Fou Tee',
  category: 'tees',
  price: 1800,
  color: 'Noir',
  colorHex: '#20201f',
  image: '/images/clo/tee-noir-front.webp',
  description: '',
  composition: '',
  fit: '',
  sizes: ['S', 'M', 'L'],
};
const input = (): CreateOrderInput => ({
  requestId: 'b15ab9ed-e67b-4acf-b508-ff63566c17b1',
  customer: {
    name: ' Test Buyer ',
    email: 'BUYER@EXAMPLE.COM ',
    phone: '+380501234567',
    city: 'Киев',
    address: 'Тестовая 10',
  },
  items: [{ productId: 'tee', size: 'M', quantity: 1 }],
});
function setup(repository?: OrdersRepository) {
  const saved = new Map<string, StoredOrder>();
  const repo = repository ?? {
    findByRequest: async (id: string) => saved.get(id),
    saveOnce: async (record: StoredOrder) => {
      if (!saved.has(record.requestId)) {
        saved.set(record.requestId, record);
      }
      return saved.get(record.requestId)!;
    },
  };
  const useCase = new CreateOrderUseCase(
    { findById: async (id) => (id === product.id ? product : undefined) },
    repo,
    { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
    () => '2026-10-31T12:00:00.000Z',
  );
  return { useCase, saved };
}

describe('CreateOrderUseCase (framework-free)', () => {
  it('uses catalog prices, normalizes customer, and stores one complete snapshot without PII in receipt', async () => {
    const { useCase, saved } = setup();
    const order = input();
    Object.assign(order.items[0], { price: 1 });
    const receipt = await useCase.execute(order);
    expect(receipt).toMatchObject({
      subtotal: 1800,
      shipping: 150,
      total: 1950,
      currency: 'UAH',
      status: 'demo',
    });
    expect(receipt.items[0]).toEqual({
      productId: 'tee',
      name: 'Le Fou Tee',
      unitPrice: 1800,
      size: 'M',
      quantity: 1,
    });
    expect(saved.get(order.requestId)?.customer.email).toBe('buyer@example.com');
    expect(JSON.stringify(receipt)).not.toContain('buyer@example.com');
  });
  it('merges variants and applies free shipping using the merged quantity', async () => {
    const { useCase } = setup();
    const order = input();
    order.items.push({ productId: 'tee', size: 'M', quantity: 2 });
    const receipt = await useCase.execute(order);
    expect(receipt.items).toHaveLength(1);
    expect(receipt.items[0].quantity).toBe(3);
    expect(receipt).toMatchObject({ subtotal: 5400, shipping: 0, total: 5400 });
  });
  it.each([0, -1, 1.5, 11, NaN])('rejects invalid quantity %s without saving', async (quantity) => {
    const { useCase, saved } = setup();
    const order = input();
    order.items[0].quantity = quantity;
    await expect(useCase.execute(order)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(saved.size).toBe(0);
  });
  it('rejects cumulative quantity over ten', async () => {
    const { useCase } = setup();
    const order = input();
    order.items[0].quantity = 6;
    order.items.push({ productId: 'tee', size: 'M', quantity: 5 });
    await expect(useCase.execute(order)).rejects.toMatchObject({
      code: 'validation',
    });
  });
  it('rejects empty orders, unavailable sizes, and unknown products', async () => {
    const { useCase } = setup();
    const empty = input();
    empty.items = [];
    await expect(useCase.execute(empty)).rejects.toMatchObject({
      code: 'validation',
    });
    const wrongSize = input();
    wrongSize.items[0].size = 'XS';
    await expect(useCase.execute(wrongSize)).rejects.toMatchObject({
      code: 'validation',
    });
    const unknown = input();
    unknown.items[0].productId = 'missing';
    await expect(useCase.execute(unknown)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
  it('returns exactly the saved receipt on retry and conflicts when content changes', async () => {
    const { useCase, saved } = setup();
    const first = await useCase.execute(input());
    expect(await useCase.execute(input())).toEqual(first);
    expect(saved.size).toBe(1);
    const changed = input();
    changed.customer.city = 'Львов';
    await expect(useCase.execute(changed)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
  it('honors the atomic winner when two requests pass the initial lookup', async () => {
    let winner: StoredOrder | undefined;
    const { useCase } = setup({
      findByRequest: async () => undefined,
      saveOnce: async (record) => {
        winner ??= record;
        return winner;
      },
    });
    const [a, b] = await Promise.all([useCase.execute(input()), useCase.execute(input())]);
    expect(a).toEqual(b);
    const changed = input();
    changed.items[0].quantity = 2;
    await expect(useCase.execute(changed)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
  it('retries an existing receipt across catalog name/price changes but uses current facts for new orders', async () => {
    const { useCase, saved } = setup();
    const original = await useCase.execute(input());
    const renamed = { ...product, name: 'Чёрная футболка', price: 2500 };
    const updated = new CreateOrderUseCase(
      { findById: async () => renamed },
      {
        findByRequest: async (id) => saved.get(id),
        saveOnce: async (order) => {
          saved.set(order.requestId, order);
          return order;
        },
      },
      { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
    );
    expect(await updated.execute(input())).toEqual(original);
    expect(saved.size).toBe(1);
    const changed = input();
    changed.items[0].quantity = 2;
    await expect(updated.execute(changed)).rejects.toMatchObject({
      code: 'conflict',
    });
    const next = input();
    next.requestId = crypto.randomUUID();
    const receipt = await updated.execute(next);
    expect(receipt.items[0]).toMatchObject({
      name: 'Чёрная футболка',
      unitPrice: 2500,
    });
    expect(receipt.total).toBe(2650);
  });
  it('compares the atomic winner against its saved catalog snapshot', async () => {
    const { useCase, saved } = setup();
    const original = await useCase.execute(input());
    const winner = saved.get(input().requestId)!;
    const concurrent = new CreateOrderUseCase(
      {
        findById: async () => ({
          ...product,
          name: 'Чёрная футболка',
          price: 2500,
        }),
      },
      { findByRequest: async () => undefined, saveOnce: async () => winner },
      { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
    );
    expect(await concurrent.execute(input())).toEqual(original);
    const changed = input();
    changed.customer.city = 'Львов';
    await expect(concurrent.execute(changed)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
  it('propagates persistence failure without reporting a successful receipt', async () => {
    const outage = new Error('database unavailable');
    const { useCase } = setup({
      findByRequest: async () => undefined,
      saveOnce: async () => {
        throw outage;
      },
    });
    await expect(useCase.execute(input())).rejects.toBe(outage);
  });

  it.each([undefined, { ...product, sizes: ['S' as const] }])(
    'returns a saved receipt when current catalog availability changes to %s',
    async (currentProduct) => {
      const { useCase, saved } = setup();
      const original = await useCase.execute(input());
      const retry = new CreateOrderUseCase(
        { findById: async () => currentProduct },
        {
          findByRequest: async (id) => saved.get(id),
          saveOnce: async () => {
            throw new Error('A retry must not write');
          },
        },
        { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
      );
      expect(await retry.execute(input())).toEqual(original);
      expect(saved.size).toBe(1);

      const changed = input();
      changed.items[0].quantity = 2;
      await expect(retry.execute(changed)).rejects.toMatchObject({ code: 'conflict' });
    },
  );

  it('retries a saved order without depending on catalog availability', async () => {
    const { useCase, saved } = setup();
    const original = await useCase.execute(input());
    const retry = new CreateOrderUseCase(
      {
        findById: async () => {
          throw new Error('Catalog is offline');
        },
      },
      {
        findByRequest: async (id) => saved.get(id),
        saveOnce: async () => {
          throw new Error('A retry must not write');
        },
      },
      { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
    );
    expect(await retry.execute(input())).toEqual(original);
  });
});
