import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { inventoryTransaction } from '../../inventory/infrastructure/inventory-transaction';
import { PostgresInventory, reserveStock } from '../../inventory/infrastructure/postgres-inventory';
import type { OrderReceipt } from '../../orders/domain/order';
import type { PaymentRecord } from '../../payments/domain/payment';
import { PostgresAdminOrdersStore } from './postgres-admin-orders.store';

async function fixture() {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 5 });
  const orders = new PostgresAdminOrdersStore(database.pool);
  await database.pool.query('INSERT INTO catalog (id, slug, payload) VALUES ($1, $1, $2)', [
    'test',
    { sizes: ['M'] },
  ]);
  await new PostgresInventory(database.pool).setPhysical('test', 'M', {
    physical: 12,
    expectedVersion: 0,
  });

  async function seed({
    number = 'SYNTHETIC',
    status = 'placed',
    total = 1800,
    payment,
    testMode = false,
  }: {
    number?: string;
    status?: OrderReceipt['status'];
    total?: number;
    payment?: PaymentRecord['status'];
    testMode?: boolean;
  } = {}) {
    const id = randomUUID();
    const receipt = {
      id,
      number,
      status,
      total,
      currency: 'UAH',
      subtotal: total - 150,
      shipping: 150,
      items: [
        { productId: 'test', size: 'M', quantity: 1, name: 'Fixture', unitPrice: total - 150 },
      ],
      createdAt: '2026-11-01T12:00:00.000Z',
    } satisfies OrderReceipt;
    const customer = {
      name: 'Ірина Тест',
      email: 'synthetic@example.test',
      phone: '+380000000000',
      city: 'Test city',
      address: 'Test branch',
    };
    const requestId = randomUUID();
    await database.pool.query('INSERT INTO orders VALUES ($1, $2, $3, $4, $5, $6)', [
      id,
      requestId,
      'private-fingerprint',
      { ...receipt, requestId },
      { ...customer, privateNote: 'private-customer-value' },
      receipt.createdAt,
    ]);
    if (payment) {
      await database.pool.query(
        `INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode, provider_id, checkout)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          `private-reference-${id}`,
          payment === 'cod_due' ? 'cod' : 'monobank',
          total * 100,
          payment,
          testMode,
          `private-invoice-${id}`,
          { data: 'private-checkout' },
        ],
      );
      if (status === 'placed' && ((payment === 'paid' && !testMode) || payment === 'cod_due')) {
        await inventoryTransaction(database.pool, (client) =>
          reserveStock(client, id, receipt.items),
        );
      }
    }
    return { id, receipt, customer, requestId };
  }

  async function makeReady(id: string) {
    await orders.update(id, { status: 'processing' });
    await orders.update(id, { status: 'ready' });
  }

  return {
    orders,
    database,
    seed,
    makeReady,
    async close() {
      try {
        await database.close();
      } finally {
        await target.close();
      }
    },
  };
}

describe('admin orders against PostgreSQL', () => {
  it('paginates literal searches, preserves legacy detail shape and reports only confirmed revenue', async () => {
    const context = await fixture();
    try {
      const { orders, seed, makeReady } = context;
      const list = async (query: Parameters<typeof orders.list>[0]) =>
        (await orders.list(query)).items.map((item) => item.id);
      const paid = await seed({ number: 'VF-_100%', payment: 'paid' });
      const cancelled = await seed({ payment: 'paid', total: 2500 });
      const returned = await seed({ payment: 'paid', total: 3000 });
      const cod = await seed({ payment: 'cod_due', testMode: true });
      const pending = await seed({ payment: 'pending' });
      const test = await seed({ payment: 'paid', testMode: true });
      const demo = await seed({ status: 'demo' });

      await makeReady(paid.id);
      await makeReady(returned.id);
      await makeReady(cod.id);
      await makeReady(pending.id);
      await orders.update(cancelled.id, { status: 'cancelled' });
      await orders.update(returned.id, { status: 'shipped', trackingNumber: 'SYN-123' });
      await orders.update(returned.id, { status: 'returned' });

      const query = { page: 1, pageSize: 25 };
      const ids = [paid, cancelled, returned, cod, pending, test, demo]
        .map(({ id }) => id)
        .sort()
        .reverse();
      expect(await list(query)).toEqual(ids);
      expect(await list({ ...query, page: 2, pageSize: 2 })).toEqual(ids.slice(2, 4));
      expect(await orders.list({ ...query, page: 100 })).toEqual({
        ...query,
        page: 100,
        items: [],
        total: 7,
      });
      expect(await list({ ...query, q: '_100%' })).toEqual([paid.id]);
      expect(await list({ ...query, q: "%' OR 1=1 --" })).toEqual([]);
      expect(await list({ ...query, q: 'іринА' })).toEqual(ids);
      expect(await list({ ...query, payment: 'paid' })).toEqual(
        ids.filter((id) => [paid.id, cancelled.id, returned.id].includes(id)),
      );
      expect(await list({ ...query, payment: 'unpaid' })).toEqual(
        ids.filter((id) => [cod.id, pending.id, test.id, demo.id].includes(id)),
      );
      expect(await list({ ...query, payment: 'unpaid', status: 'ready' })).toEqual(
        ids.filter((id) => [cod.id, pending.id].includes(id)),
      );
      expect(await orders.get(test.id)).toMatchObject({
        paymentStatus: 'paid',
        paymentTestMode: true,
      });
      expect(await orders.get(cod.id)).toMatchObject({
        paymentStatus: 'cod_due',
        paymentTestMode: false,
      });

      const legacy = await orders.get(demo.id);
      expect(legacy).toMatchObject({
        id: demo.id,
        fulfillmentStatus: 'new',
        paymentStatus: 'none',
        paymentTestMode: false,
        trackingNumber: null,
        receipt: demo.receipt,
        customer: demo.customer,
      });
      expect(JSON.stringify(legacy)).not.toMatch(/private|requestId/);
      expect(JSON.stringify(await orders.get(paid.id))).not.toMatch(/private|requestId/);
      expect(JSON.stringify(await orders.list(query))).not.toContain('synthetic@example.test');
      expect(await orders.overview()).toEqual({
        orderCount: 5,
        paidOrderCount: 1,
        paidTotal: paid.receipt.total,
        toShipCount: 2,
        currency: 'UAH',
      });
    } finally {
      await context.close();
    }
  });

  it('serializes competing transitions and rolls back an invalid combined patch', async () => {
    const context = await fixture();
    try {
      const { orders, seed, makeReady, database } = context;
      const unpaid = await seed();
      const cod = await seed({ payment: 'cod_due' });
      await makeReady(unpaid.id);
      await makeReady(cod.id);
      await expect(
        orders.update(unpaid.id, { status: 'shipped', trackingNumber: 'BLOCKED' }),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await orders.get(unpaid.id)).toMatchObject({
        fulfillmentStatus: 'ready',
        trackingNumber: null,
      });
      await expect(orders.update(cod.id, { status: 'shipped' })).rejects.toMatchObject({
        code: 'conflict',
      });

      const competing = await Promise.allSettled([
        orders.update(cod.id, { status: 'shipped', trackingNumber: 'SYN-100' }),
        orders.update(cod.id, { status: 'cancelled' }),
      ]);
      expect(competing.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(competing).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ code: 'conflict' }),
        }),
      );
      const detail = await orders.get(cod.id);
      expect(detail.trackingNumber).toBe(detail.fulfillmentStatus === 'shipped' ? 'SYN-100' : null);
      expect(detail.paymentStatus).toBe('cod_due');

      const { rows } = await database.pool.query(
        'SELECT request_id, fingerprint, receipt FROM orders WHERE id = $1',
        [cod.id],
      );
      expect(rows[0]).toEqual({
        request_id: cod.requestId,
        fingerprint: 'private-fingerprint',
        receipt: { ...cod.receipt, requestId: cod.requestId },
      });
    } finally {
      await context.close();
    }
  });
});
