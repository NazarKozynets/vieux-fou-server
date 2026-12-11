import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../../scripts/lib/test-database.mjs';
import { openDatabase } from './database';
import { PostgresOrdersRepository } from '../../modules/orders/infrastructure/postgres-orders.repository';
import { PostgresNewsletterRepository } from '../../modules/newsletter/infrastructure/postgres-newsletter.repository';
import type { StoredOrder } from '../../modules/orders/domain/order';

const record = (): StoredOrder => ({
  requestId: 'b15ab9ed-e67b-4acf-b508-ff63566c17b1',
  fingerprint: 'a'.repeat(64),
  customer: {
    name: 'Test',
    email: 'test@example.com',
    phone: '+380501234567',
    city: 'Киев',
    address: 'Тестовая 10',
  },
  receipt: {
    id: crypto.randomUUID(),
    number: 'VF-TEST',
    subtotal: 1800,
    shipping: 150,
    total: 1950,
    currency: 'UAH',
    status: 'demo',
    items: [
      { productId: 'vf-tee-01', name: 'Le Fou Tee', unitPrice: 1800, size: 'M', quantity: 1 },
    ],
    createdAt: new Date().toISOString(),
  },
});

describe('real PostgreSQL adapters and migrations', () => {
  it('migrates once and reads a saved order after reconnect', async () => {
    const target = await testDatabase();
    const order = record();
    try {
      for (let index = 0; index < 2; index++) {
        const database = await openDatabase({ url: target.url, poolSize: 4 });
        try {
          const repository = new PostgresOrdersRepository(database.pool);
          if (index === 0) {
            await repository.saveOnce(order);
          }
          expect(await repository.findByRequest(order.requestId)).toEqual(order);
          expect(
            (await database.pool.query('SELECT version FROM schema_migrations ORDER BY version'))
              .rows,
          ).toEqual([
            { version: '001_initial.sql' },
            { version: '002_prepared_fitting.sql' },
            { version: '003_checkout_payments.sql' },
            { version: '004_admin_auth.sql' },
            { version: '005_admin_fulfillment.sql' },
            { version: '006_admin_catalog.sql' },
            { version: '007_catalog_models.sql' },
            { version: '008_inventory.sql' },
            { version: '009_notifications.sql' },
          ]);
        } finally {
          await database.close();
        }
      }
    } finally {
      await target.close();
    }
  });
  it('saves one atomic winner and newsletter duplicates remain one row', async () => {
    const target = await testDatabase();
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    try {
      const repository = new PostgresOrdersRepository(database.pool);
      const first = record();
      const second = { ...record(), fingerprint: 'b'.repeat(64) };
      const winners = await Promise.all(
        [first, second, ...Array.from({ length: 6 }, () => first)].map((order) =>
          repository.saveOnce(order),
        ),
      );
      expect(winners.every((winner) => winner.receipt.id === winners[0].receipt.id)).toBe(true);
      expect(
        (await database.pool.query('SELECT COUNT(*)::int AS count FROM orders')).rows[0].count,
      ).toBe(1);
      const newsletter = new PostgresNewsletterRepository(database.pool);
      await newsletter.subscribe('test@example.com', first.receipt.createdAt);
      await newsletter.subscribe('test@example.com', first.receipt.createdAt);
      expect(
        (await database.pool.query('SELECT COUNT(*)::int AS count FROM newsletter')).rows[0].count,
      ).toBe(1);
    } finally {
      await database.close();
      await target.close();
    }
  });
  it('does not report success if persistence fails', async () => {
    const target = await testDatabase();
    const database = await openDatabase({ url: target.url, poolSize: 4 });
    const repository = new PostgresOrdersRepository(database.pool);
    await database.close();
    try {
      await expect(repository.saveOnce(record())).rejects.toThrow();
    } finally {
      await target.close();
    }
  });
});
