import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './database';
import { SqliteOrdersRepository } from '../../modules/orders/infrastructure/sqlite-orders.repository';
import { SqliteNewsletterRepository } from '../../modules/newsletter/infrastructure/sqlite-newsletter.repository';
import type { StoredOrder } from '../../modules/orders/domain/order';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});
function folder() {
  const path = mkdtempSync(join(tmpdir(), 'vf-onion-test-'));
  folders.push(path);
  return path;
}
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

describe('real SQLite adapters and migrations', () => {
  it('preserves legacy data, migrates once, and reads a retry after reconnect', async () => {
    const directory = folder();
    const legacy = new DatabaseSync(join(directory, 'vieux-fou.sqlite'));
    legacy.exec(
      'CREATE TABLE orders (id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL, receipt TEXT NOT NULL, customer TEXT NOT NULL, created_at TEXT NOT NULL); CREATE TABLE newsletter (email TEXT PRIMARY KEY, created_at TEXT NOT NULL)',
    );
    const order = record();
    legacy
      .prepare('INSERT INTO orders VALUES(?,?,?,?,?,?)')
      .run(
        order.receipt.id,
        order.requestId,
        order.fingerprint,
        JSON.stringify(order.receipt),
        JSON.stringify(order.customer),
        order.receipt.createdAt,
      );
    legacy.close();
    for (let index = 0; index < 2; index++) {
      const database = await openDatabase({ driver: 'sqlite', directory });
      if (database.driver !== 'sqlite') {
        throw new Error('Wrong driver');
      }
      try {
        expect(
          await new SqliteOrdersRepository(database.connection).findByRequest(order.requestId),
        ).toEqual(order);
        expect(
          database.connection
            .prepare('SELECT version FROM schema_migrations ORDER BY version')
            .all(),
        ).toEqual([{ version: '001_initial.sql' }, { version: '002_prepared_fitting.sql' }]);
      } finally {
        await database.close();
      }
    }
  });
  it('saves one atomic winner and newsletter duplicates remain one row', async () => {
    const database = await openDatabase({ driver: 'sqlite', directory: folder() });
    if (database.driver !== 'sqlite') {
      throw new Error('Wrong driver');
    }
    try {
      const repository = new SqliteOrdersRepository(database.connection);
      const first = record();
      const second = { ...record(), fingerprint: 'b'.repeat(64) };
      expect(await repository.saveOnce(first)).toEqual(first);
      expect(await repository.saveOnce(second)).toEqual(first);
      expect(database.connection.prepare('SELECT COUNT(*) AS count FROM orders').get()?.count).toBe(
        1,
      );
      const newsletter = new SqliteNewsletterRepository(database.connection);
      await newsletter.subscribe('test@example.com', first.receipt.createdAt);
      await newsletter.subscribe('test@example.com', first.receipt.createdAt);
      expect(
        database.connection.prepare('SELECT COUNT(*) AS count FROM newsletter').get()?.count,
      ).toBe(1);
    } finally {
      await database.close();
    }
  });
  it('does not report success if persistence fails', async () => {
    const database = await openDatabase({ driver: 'sqlite', directory: folder() });
    if (database.driver !== 'sqlite') {
      throw new Error('Wrong driver');
    }
    const repository = new SqliteOrdersRepository(database.connection);
    await database.close();
    await expect(repository.saveOnce(record())).rejects.toThrow();
  });
});
