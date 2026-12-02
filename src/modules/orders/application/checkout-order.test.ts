import { describe, expect, it } from 'vitest';
import { products } from '../../catalog/infrastructure/products';
import { CreateOrderUseCase } from './create-order';
import type { CreateOrderInput, StoredOrder } from '../domain/order';

function setup() {
  const saved = new Map<string, StoredOrder>();
  let online = true;
  let resolutions = 0;
  const useCase = new CreateOrderUseCase(
    {
      findById: async () => {
        if (!online) {
          throw new Error('catalog unavailable');
        }
        return products[0];
      },
    },
    {
      findByRequest: async (id) => saved.get(id),
      saveOnce: async (order) => {
        if (!saved.has(order.requestId)) {
          saved.set(order.requestId, order);
        }
        return saved.get(order.requestId)!;
      },
    },
    { fingerprint: (value) => value, nextId: () => crypto.randomUUID() },
    () => '2026-11-02T00:00:00.000Z',
    {
      execute: async (selection) => {
        resolutions++;
        if (!online) {
          throw new Error('courier unavailable');
        }
        return {
          ...selection,
          cityName: 'Київ',
          branchName: 'Відділення №1',
          address: 'Хрещатик, 1',
          postcode: '01001',
        };
      },
    },
  );
  const input: CreateOrderInput = {
    requestId: crypto.randomUUID(),
    customer: {
      name: 'Buyer',
      email: 'buyer@example.test',
      phone: '+380501234567',
      city: 'spoofed city',
      address: 'spoofed address',
    },
    items: [{ productId: products[0].id, size: products[0].sizes[0], quantity: 1 }],
    paymentMethod: 'cod',
    delivery: { country: 'UA', carrier: 'nova_poshta', cityId: 'city', branchId: 'branch' },
  };
  return {
    input,
    saved,
    useCase,
    offline: () => {
      online = false;
    },
    resolutions: () => resolutions,
  };
}

describe('real checkout order invariants', () => {
  it('stores authoritative destination and payment choice without marking the order paid', async () => {
    const { input, useCase, saved } = setup();
    const receipt = await useCase.execute(input);
    expect(receipt).toMatchObject({
      status: 'placed',
      paymentMethod: 'cod',
      delivery: { cityName: 'Київ', address: 'Хрещатик, 1' },
    });
    expect(saved.get(input.requestId)?.customer).toMatchObject({
      city: 'Київ',
      address: 'Хрещатик, 1',
    });
    expect(JSON.stringify(receipt)).not.toContain(input.customer.email);
  });

  it('replays a saved destination during provider outages, but rejects changed bank or branch', async () => {
    const { input, useCase, offline, resolutions } = setup();
    const receipt = await useCase.execute(input);
    offline();
    expect(await useCase.execute(input)).toEqual(receipt);
    expect(resolutions()).toBe(1);
    await expect(useCase.execute({ ...input, paymentMethod: 'monobank' })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      useCase.execute({ ...input, delivery: { ...input.delivery!, branchId: 'other' } }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      useCase.execute({ ...input, paymentMethod: undefined, delivery: undefined }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('does not persist checkout if destination validation fails or only one selection was supplied', async () => {
    const { input, useCase, saved, offline } = setup();
    await expect(useCase.execute({ ...input, delivery: undefined })).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(useCase.execute({ ...input, paymentMethod: undefined })).rejects.toMatchObject({
      code: 'validation',
    });
    offline();
    await expect(useCase.execute(input)).rejects.toThrow();
    expect(saved.size).toBe(0);
  });
});
