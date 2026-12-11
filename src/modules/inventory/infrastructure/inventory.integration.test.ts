import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { PostgresAdminOrdersStore } from '../../admin-orders/infrastructure/postgres-admin-orders.store';
import type { FulfillmentStatus } from '../../admin-orders/domain/fulfillment';
import type { Size } from '../../catalog/domain/product';
import { DatabaseCatalogRepository } from '../../catalog/infrastructure/database-catalog.repository';
import { products } from '../../catalog/infrastructure/products';
import { StaticCatalogRepository } from '../../catalog/infrastructure/static-catalog.repository';
import { CreateOrderUseCase } from '../../orders/application/create-order';
import { SavedPayableOrderReader } from '../../orders/application/payable-order-reader';
import type { CartItem, CreateOrderInput, OrderReceipt } from '../../orders/domain/order';
import { CryptoOrderIdentity } from '../../orders/infrastructure/crypto-order-identity';
import { PostgresOrdersRepository } from '../../orders/infrastructure/postgres-orders.repository';
import type { PaymentGateway } from '../../payments/application/payment-ports';
import { Payments } from '../../payments/application/payments';
import type { PaymentEvent, PaymentProvider, PaymentStatus } from '../../payments/domain/payment';
import { PaymentReconciliationWorker } from '../../payments/infrastructure/payment-reconciliation.worker';
import { PostgresPaymentsRepository } from '../../payments/infrastructure/postgres-payments.repository';
import { PostgresInventory } from './postgres-inventory';

const black = 'vf-tee-01';
const white = 'vf-tee-02';
const instant = '2026-11-02T12:00:00.000Z';
const customer = {
  name: 'Synthetic Buyer',
  email: 'synthetic@example.test',
  phone: '+380501234567',
  city: 'Test city',
  address: 'Test address',
};
const delivery = {
  country: 'UA',
  carrier: 'nova_poshta',
  cityId: 'test-city',
  branchId: 'test-branch',
  cityName: 'Test city',
  branchName: 'Test branch',
  address: 'Test address',
  postcode: '00000',
} as const;

function item(productId: string, size: Size = 'M', quantity = 1): CartItem {
  return { productId, size, quantity };
}

function request(paymentMethod: PaymentProvider, ...items: CartItem[]): CreateOrderInput {
  return {
    requestId: randomUUID(),
    customer,
    items: items.length ? items : [item(white)],
    paymentMethod,
    delivery,
  };
}

function checkout(pool: Pool, catalog = new StaticCatalogRepository()) {
  const orders = new PostgresOrdersRepository(pool);
  return {
    orders,
    create: new CreateOrderUseCase(catalog, orders, new CryptoOrderIdentity(), () => instant, {
      execute: async () => delivery,
    }),
    payable: new SavedPayableOrderReader(orders),
  };
}

async function fixture() {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 6 });
  const catalog = new DatabaseCatalogRepository(database);
  try {
    await catalog.seed(products);
  } catch (error) {
    await database.close();
    await target.close();
    throw error;
  }

  const inventory = new PostgresInventory(database.pool);
  return {
    pool: database.pool,
    url: target.url,
    inventory,
    catalog,
    admin: new PostgresAdminOrdersStore(database.pool),
    ...checkout(database.pool),
    async close() {
      try {
        await database.close();
      } finally {
        await target.close();
      }
    },
  };
}

async function position(inventory: PostgresInventory, productId: string, size: Size = 'M') {
  const { items } = await inventory.list(productId);
  const row = items.find((candidate) => candidate.size === size);
  if (!row) {
    throw new Error('Missing fixture warehouse position');
  }
  return row;
}

async function available(pool: Pool, productId: string, size: Size = 'M'): Promise<boolean> {
  const { rows } = await pool.query<{ available: boolean }>(
    'SELECT available FROM stock_availability WHERE product_id = $1 AND size = $2',
    [productId, size],
  );
  return rows[0]?.available === true;
}

function gateway(overrides: Partial<PaymentGateway> = {}): PaymentGateway {
  return {
    provider: 'monobank',
    available: true,
    create: async ({ reference }) => ({
      providerId: reference,
      checkout: { kind: 'redirect', url: 'https://pay.example.test/fixture' },
    }),
    status: async () => undefined,
    verifyWebhook: async () => {
      throw new Error('This fixture has no callback');
    },
    ...overrides,
  };
}

function paymentEvent(receipt: OrderReceipt, patch: Partial<PaymentEvent> = {}): PaymentEvent {
  return {
    provider: 'monobank',
    reference: 'vf_' + receipt.id,
    providerId: 'fixture_' + receipt.id,
    amount: receipt.total * 100,
    currency: 'UAH',
    status: 'paid',
    providerTime: 100,
    ...patch,
  };
}

async function set(inventory: PostgresInventory, line: CartItem, physical: number) {
  const { productId, size } = line;
  const { version } = await position(inventory, productId, size);
  return inventory.setPhysical(productId, size, { physical, expectedVersion: version });
}

async function waitForBothContenders(pool: Pool, pids: number[]) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query<{ waiting: number }>(
      'SELECT count(DISTINCT pid)::int AS waiting FROM pg_locks WHERE pid = ANY($1::int[]) AND NOT granted',
      [pids],
    );
    if (rows[0].waiting === pids.length) {
      return;
    }
    await setTimeout(10);
  }
  throw new Error('Checkout contenders did not both reach the PostgreSQL lock');
}

describe('inventory with independent PostgreSQL connections', () => {
  it('allows one winner when COD and online checkout compete for the final unit of one size', async () => {
    const context = await fixture();
    const onlinePool = new Pool({ connectionString: context.url, max: 1 });
    const codPool = new Pool({ connectionString: context.url, max: 1 });
    try {
      const { inventory, pool } = context;
      expect(await position(inventory, white)).toEqual({
        size: 'M',
        physical: null,
        reserved: 0,
        available: 0,
        version: 0,
      });
      expect(await available(pool, white)).toBe(false);
      await set(inventory, item(white), 1);
      await set(inventory, item(white, 'L'), 1);
      await set(inventory, item(black), 1);
      const backends = await Promise.all(
        [onlinePool, codPool].map((connection) =>
          connection.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'),
        ),
      );
      const pids = backends.map(({ rows }) => rows[0].pid);
      expect(new Set(pids).size).toBe(2);

      const online = request('monobank');
      const cod = request('cod');
      const onlineCheckout = checkout(onlinePool);
      const codCheckout = checkout(codPool);
      await onlineCheckout.create.execute(online);
      let creates = 0;
      const bank = gateway();
      const payments = new Payments(
        onlineCheckout.payable,
        new PostgresPaymentsRepository(onlinePool),
        [
          gateway({
            create: async (invoice) => {
              creates++;
              return bank.create(invoice);
            },
          }),
        ],
        false,
      );

      const start = () =>
        Promise.allSettled([payments.session(online.requestId), codCheckout.create.execute(cod)]);
      let contenders: ReturnType<typeof start>;
      const lock = await pool.connect();
      try {
        await lock.query('BEGIN');
        // Make both independent transactions reach the same stock row before picking a winner.
        await lock.query(
          'SELECT 1 FROM inventory_positions WHERE product_id = $1 AND size = $2 FOR UPDATE',
          [white, 'M'],
        );
        contenders = start();
        await waitForBothContenders(pool, pids);
      } finally {
        try {
          await lock.query('ROLLBACK');
        } finally {
          lock.release();
        }
      }
      const results = await contenders;
      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(results).toContainEqual({
        status: 'rejected',
        reason: expect.objectContaining({ code: 'conflict' }),
      });
      expect(creates).toBe(results[0].status === 'fulfilled' ? 1 : 0);
      expect((await codCheckout.orders.findByRequest(cod.requestId)) !== undefined).toBe(
        results[1].status === 'fulfilled',
      );
      expect(await position(inventory, white)).toMatchObject({
        physical: 1,
        reserved: 1,
        available: 0,
      });
      expect(await available(pool, white)).toBe(false);
      expect(await available(pool, white, 'L')).toBe(true);
      expect(await available(pool, black)).toBe(true);
      expect((await pool.query('SELECT * FROM checkout_payments')).rowCount).toBe(1);
      const soldOut = await pool.query(
        "SELECT kind FROM admin_notifications WHERE product_id = $1 AND kind = 'stock.sold_out'",
        [white],
      );
      expect(soldOut.rows).toEqual([{ kind: 'stock.sold_out' }]);
    } finally {
      await Promise.all([onlinePool.end(), codPool.end()]);
      await context.close();
    }
  });

  it('rolls back a rejected multi-item COD and a database write failure, then replays the saved receipt', async () => {
    const context = await fixture();
    try {
      const { inventory, pool, orders } = context;
      const whiteM = item(white);
      const blackM = item(black);
      const cod = request('cod', blackM, whiteM);
      await set(inventory, blackM, 1);

      async function assertNoPartialWrite() {
        expect(await orders.findByRequest(cod.requestId)).toBeUndefined();
        expect(await position(inventory, black)).toMatchObject({ reserved: 0, available: 1 });
        expect(await position(inventory, white)).toMatchObject({ reserved: 0 });
        expect((await pool.query('SELECT * FROM checkout_payments')).rowCount).toBe(0);
        expect((await pool.query('SELECT * FROM admin_notifications')).rowCount).toBe(0);
      }

      await expect(context.create.execute(cod)).rejects.toMatchObject({ code: 'conflict' });
      await assertNoPartialWrite();
      await set(inventory, whiteM, 1);
      await pool.query(
        "CREATE FUNCTION reject_payment_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic payment persistence failure'; END $$",
      );
      await pool.query(
        'CREATE TRIGGER reject_payment_insert BEFORE INSERT ON checkout_payments FOR EACH ROW EXECUTE FUNCTION reject_payment_insert()',
      );
      await expect(context.create.execute(cod)).rejects.toThrow(
        'synthetic payment persistence failure',
      );
      await assertNoPartialWrite();

      await pool.query('DROP TRIGGER reject_payment_insert ON checkout_payments');
      const receipt = await context.create.execute(cod);
      expect(await context.admin.get(receipt.id)).toMatchObject({ paymentStatus: 'cod_due' });
      expect(await position(inventory, black)).toMatchObject({ reserved: 1, available: 0 });
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      const unavailableCatalog = new StaticCatalogRepository();
      unavailableCatalog.findById = async () => {
        throw new Error('catalog is offline');
      };
      const retry = checkout(pool, unavailableCatalog).create;
      expect(await retry.execute(cod)).toEqual(receipt);
      await expect(retry.execute({ ...cod, items: [blackM] })).rejects.toMatchObject({
        code: 'conflict',
      });
      const payments = new Payments(
        context.payable,
        new PostgresPaymentsRepository(pool),
        [],
        false,
      );
      expect(await payments.session(cod.requestId)).toEqual({ provider: 'cod', status: 'cod_due' });
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      const notifications = await pool.query(
        "SELECT kind FROM admin_notifications WHERE order_id = $1 AND kind = 'order.created'",
        [receipt.id],
      );
      expect(notifications.rows).toEqual([{ kind: 'order.created' }]);
    } finally {
      await context.close();
    }
  });

  it('keeps ambiguous payment obligations until merchant confirmation and deduplicates callbacks', async () => {
    const context = await fixture();
    try {
      const { inventory, pool, payable } = context;
      await set(inventory, item(white), 1);
      const online = request('monobank');
      const receipt = await context.create.execute(online);
      let creates = 0;
      let reservedAtCreate: number | undefined;
      let callback = paymentEvent(receipt, { status: 'expired', providerTime: 1 });
      const repository = new PostgresPaymentsRepository(pool);
      const payments = new Payments(
        payable,
        repository,
        [
          gateway({
            create: async () => {
              creates++;
              reservedAtCreate = (await position(inventory, white)).reserved;
              throw new Error('Synthetic bank persisted the invoice but the response was lost');
            },
            verifyWebhook: async () => callback,
          }),
        ],
        false,
      );

      expect(await payments.session(online.requestId)).toMatchObject({
        status: 'reconciliation_required',
      });
      expect(await payments.session(online.requestId)).toMatchObject({
        status: 'reconciliation_required',
      });
      expect(creates).toBe(1);
      expect(reservedAtCreate).toBe(1);
      await payments.webhook('monobank', { signature: 'synthetic-callback' });
      await payments.webhook('monobank', { signature: 'synthetic-callback' });
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      const review = await pool.query(
        "SELECT kind FROM admin_notifications WHERE order_id = $1 AND kind = 'payment.review'",
        [receipt.id],
      );
      expect(review.rows).toEqual([{ kind: 'payment.review' }]);
      callback = { ...callback, status: 'paid', providerTime: 2 };
      await payments.webhook('monobank', { signature: 'synthetic-callback' });
      await payments.webhook('monobank', { signature: 'synthetic-callback' });
      expect(await payments.status(online.requestId)).toMatchObject({ status: 'paid' });
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      const paid = await pool.query(
        "SELECT kind FROM admin_notifications WHERE order_id = $1 AND kind = 'payment.paid'",
        [receipt.id],
      );
      expect(paid.rows).toEqual([{ kind: 'payment.paid' }]);

      await context.admin.update(receipt.id, { status: 'cancelled' });
      await context.admin.update(receipt.id, { status: 'cancelled' });
      expect(await position(inventory, white)).toMatchObject({
        physical: 1,
        reserved: 0,
        available: 1,
      });
      expect((await repository.find(receipt.id))?.status).toBe('paid');
    } finally {
      await context.close();
    }
  });

  it('checks overdue payments in the background and releases a cancelled order only after final closure', async () => {
    const context = await fixture();
    try {
      const { admin, inventory, pool, payable } = context;
      await set(inventory, item(white), 1);
      const online = request('monobank');
      const receipt = await context.create.execute(online);
      const expiresAt = new Date(Date.now() + 60_000).toISOString();
      const providerId = 'fixture_' + receipt.id;
      let statement = paymentEvent(receipt, { status: 'failed', providerTime: 1 });
      let bankReads = 0;
      const repository = new PostgresPaymentsRepository(pool);
      const payments = new Payments(
        payable,
        repository,
        [
          gateway({
            create: async () => ({
              providerId,
              expiresAt,
              checkout: { kind: 'redirect', url: 'https://pay.example.test/fixture' },
            }),
            status: async () => {
              bankReads++;
              return statement;
            },
          }),
        ],
        false,
      );
      expect(await payments.session(online.requestId)).toMatchObject({
        status: 'pending',
        expiresAt,
      });
      await admin.update(receipt.id, { status: 'cancelled' });
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      await pool.query(
        "UPDATE checkout_payments SET next_check_at = now(), created_at = now() - interval '16 minutes' WHERE order_id = $1",
        [receipt.id],
      );

      const worker = new PaymentReconciliationWorker(payments, repository);
      const other = new PaymentReconciliationWorker(payments, new PostgresPaymentsRepository(pool));
      await Promise.all([worker.tick(), other.tick()]);
      await worker.tick();
      expect(bankReads).toBe(1);
      expect((await repository.find(receipt.id))?.status).toBe('failed');
      expect(await position(inventory, white)).toMatchObject({ reserved: 1, available: 0 });
      const review = await pool.query(
        "SELECT kind FROM admin_notifications WHERE order_id = $1 AND kind = 'payment.review'",
        [receipt.id],
      );
      expect(review.rows).toEqual([{ kind: 'payment.review' }]);

      statement = { ...statement, status: 'expired', providerTime: 2, closedUnpaid: true };
      const makeDue = () =>
        pool.query('UPDATE checkout_payments SET next_check_at = now() WHERE order_id = $1', [
          receipt.id,
        ]);
      await makeDue();
      await worker.tick();
      expect(await position(inventory, white)).toMatchObject({
        physical: 1,
        reserved: 0,
        available: 1,
      });
      expect(await repository.find(receipt.id)).toMatchObject({
        status: 'expired',
        closedUnpaid: true,
      });
      await makeDue();
      await worker.tick();
      expect(bankReads).toBe(2);
    } finally {
      await context.close();
    }
  });

  it('keeps commitments after a shortage and adds only accepted sellable returns', async () => {
    const context = await fixture();
    try {
      const { inventory, admin, pool, catalog } = context;
      const whiteM = item(white, 'M', 2);
      const initial = await set(inventory, whiteM, 3);
      const receipt = await context.create.execute(request('cod', whiteM));
      await expect(
        inventory.setPhysical(white, 'M', { physical: 1, expectedVersion: initial.version }),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await set(inventory, whiteM, 1)).toMatchObject({
        physical: 1,
        reserved: 2,
        available: 0,
      });
      expect(await available(pool, white)).toBe(false);
      await set(inventory, whiteM, 1);
      const shortage = await pool.query(
        "SELECT kind FROM admin_notifications WHERE product_id = $1 AND kind = 'stock.shortage'",
        [white],
      );
      expect(shortage.rows).toEqual([{ kind: 'stock.shortage' }]);

      await admin.update(receipt.id, { status: 'processing' });
      await admin.update(receipt.id, { status: 'ready' });
      const ship = { status: 'shipped', trackingNumber: 'SYN-123' } as const;
      await expect(admin.update(receipt.id, ship)).rejects.toMatchObject({ code: 'conflict' });
      expect(await admin.get(receipt.id)).toMatchObject({ fulfillmentStatus: 'ready' });
      await set(inventory, whiteM, 2);
      await admin.update(receipt.id, ship);
      await admin.update(receipt.id, ship);
      expect(await position(inventory, white)).toMatchObject({
        physical: 0,
        reserved: 0,
        available: 0,
      });

      const first = {
        requestId: randomUUID(),
        items: [{ ...item(white), sellable: false }],
      };
      expect(await admin.receiveReturn(receipt.id, first)).toMatchObject({
        returns: [{ productId: white, size: 'M', received: 1, sellable: 0 }],
      });
      expect(await position(inventory, white)).toMatchObject({
        physical: 0,
        reserved: 0,
        available: 0,
      });
      const next = {
        requestId: randomUUID(),
        items: [{ ...item(white), sellable: true }],
      };
      const variant = await catalog.findById(white);
      if (!variant) {
        throw new Error('Missing fixture catalog variant');
      }
      await catalog.updateProduct({
        ...variant,
        active: true,
        sizes: variant.sizes.filter((size) => size !== 'M'),
      });
      expect(await admin.receiveReturn(receipt.id, next)).toMatchObject({
        returns: [{ productId: white, size: 'M', received: 2, sellable: 1 }],
      });
      await admin.receiveReturn(receipt.id, next);
      expect(await available(pool, white)).toBe(false);
      await catalog.updateProduct({ ...variant, active: true });
      expect(await position(inventory, white)).toMatchObject({
        physical: 1,
        reserved: 0,
        available: 1,
      });
      expect(await available(pool, white)).toBe(true);
      await expect(
        admin.receiveReturn(receipt.id, { ...next, items: first.items }),
      ).rejects.toMatchObject({ code: 'conflict' });
      await expect(
        admin.receiveReturn(receipt.id, { ...next, requestId: randomUUID() }),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await position(inventory, white)).toMatchObject({
        physical: 1,
        reserved: 0,
        available: 1,
      });
      expect(await admin.get(receipt.id)).toMatchObject({
        returns: [{ productId: white, size: 'M', received: 2, sellable: 1 }],
      });
    } finally {
      await context.close();
    }
  });
});

it('migrates exact legacy commitments once and keeps uncounted stock unavailable', async () => {
  const target = await testDatabase();
  const legacy = new Pool({ connectionString: target.url, max: 1 });
  let database: Awaited<ReturnType<typeof openDatabase>> | undefined;
  try {
    const path = 'src/infrastructure/database/migrations/postgres';
    const migrations = (await readdir(path))
      .filter((name) => /^\d+_.+\.sql$/.test(name) && Number(name.split('_')[0]) < 7)
      .sort();
    await legacy.query(
      'CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL)',
    );
    for (const name of migrations) {
      await legacy.query(await readFile(join(path, name), 'utf8'));
      await legacy.query('INSERT INTO schema_migrations VALUES ($1, now())', [name]);
    }
    for (const product of products) {
      await legacy.query('INSERT INTO catalog (id, slug, payload) VALUES ($1, $2, $3)', [
        product.id,
        product.slug,
        product,
      ]);
    }

    async function seed({
      paymentMethod = 'monobank',
      payment,
      fulfillment,
      lines = [item(white)],
    }: {
      paymentMethod?: PaymentProvider;
      payment?: PaymentStatus;
      fulfillment?: FulfillmentStatus;
      lines?: CartItem[];
    }) {
      const id = randomUUID();
      const receipt: OrderReceipt = {
        id,
        number: 'SYN-' + id.slice(0, 8),
        currency: 'UAH',
        status: 'placed',
        paymentMethod,
        delivery,
        subtotal: 1800,
        shipping: 0,
        total: 1800,
        items: lines.map((line) => ({ ...line, name: 'Legacy fixture', unitPrice: 1800 })),
        createdAt: instant,
      };
      await legacy.query('INSERT INTO orders VALUES ($1, $2, $3, $4, $5, $6)', [
        id,
        randomUUID(),
        'legacy-fingerprint',
        receipt,
        customer,
        instant,
      ]);
      if (payment) {
        await legacy.query(
          'INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode) VALUES ($1, $2, $3, 180000, $4, false)',
          [id, 'vf_' + id, paymentMethod, payment],
        );
      }
      if (fulfillment) {
        await legacy.query(
          'INSERT INTO admin_order_fulfillment (order_id, status, tracking_number) VALUES ($1, $2, $3)',
          [id, fulfillment, fulfillment === 'shipped' ? 'SYN-LEGACY' : null],
        );
      }
      return { id, receipt };
    }

    const paid = await seed({ payment: 'paid', lines: [item(white, 'M', 2)] });
    const cod = await seed({ paymentMethod: 'cod' });
    const pending = await seed({ payment: 'pending', lines: [item(black)] });
    const expired = await seed({ payment: 'expired', lines: [item(white, 'L')] });
    const cancelledWhilePending = await seed({
      payment: 'pending',
      fulfillment: 'cancelled',
      lines: [item(black, 'L')],
    });
    await seed({ payment: 'paid', fulfillment: 'shipped', lines: [item(white, 'M', 3)] });
    await seed({ paymentMethod: 'cod', fulfillment: 'cancelled', lines: [item(white, 'M', 4)] });
    await seed({ lines: [item(white, 'M', 5)] });
    const removedSize = await seed({ payment: 'paid', lines: [item('vf-knit-01', 'XS')] });
    const partlyMapped = await seed({
      payment: 'paid',
      lines: [item('unknown-colour'), item(white, 'M', 7)],
    });

    async function assertMigration(pool: Pool) {
      const inventory = new PostgresInventory(pool);
      expect(await position(inventory, white)).toMatchObject({
        physical: null,
        reserved: 10,
        available: 0,
      });
      expect(await position(inventory, white, 'L')).toMatchObject({
        physical: null,
        reserved: 1,
        available: 0,
      });
      expect(await position(inventory, black)).toMatchObject({
        physical: null,
        reserved: 1,
        available: 0,
      });
      expect(await available(pool, 'unknown-colour')).toBe(false);
      expect(await available(pool, white)).toBe(false);
      expect(await new PostgresPaymentsRepository(pool).find(cod.id)).toMatchObject({
        provider: 'cod',
        status: 'cod_due',
      });
      const inventoryRows = await pool.query(
        'SELECT order_id FROM inventory_reservations ORDER BY order_id',
      );
      expect(inventoryRows.rows.map(({ order_id }) => order_id)).toEqual(
        [
          paid.id,
          cod.id,
          pending.id,
          expired.id,
          cancelledWhilePending.id,
          partlyMapped.id,
          removedSize.id,
        ].sort(),
      );
      expect(
        (await pool.query('SELECT receipt FROM orders WHERE id = $1', [paid.id])).rows[0].receipt,
      ).toEqual(paid.receipt);
    }

    database = await openDatabase({ url: target.url, poolSize: 3 });
    await assertMigration(database.pool);
    await database.close();
    database = undefined;
    database = await openDatabase({ url: target.url, poolSize: 3 });
    await assertMigration(database.pool);
    const variant = 'vf-knit-01';
    await database.pool.query(
      `UPDATE catalog SET payload = jsonb_set(payload::jsonb, '{sizes}', '["XS", "S", "M"]')::text WHERE id = $1`,
      [variant],
    );
    const inventory = new PostgresInventory(database.pool);
    const counted = await inventory.setPhysical(variant, 'XS', { physical: 1, expectedVersion: 0 });
    expect(counted).toMatchObject({ reserved: 1, available: 0, version: 1 });
    expect(await available(database.pool, variant, 'XS')).toBe(false);
    await new PostgresAdminOrdersStore(database.pool).update(removedSize.id, {
      status: 'cancelled',
    });
    expect(await available(database.pool, variant, 'XS')).toBe(true);
    expect(await position(inventory, variant, 'XS')).toMatchObject({ available: 1, version: 2 });

    await database.pool.query('INSERT INTO catalog (id, slug, payload) VALUES ($1, $1, $2)', [
      'unknown-colour',
      { sizes: ['M'] },
    ]);
    const added = await inventory.setPhysical('unknown-colour', 'M', {
      physical: 1,
      expectedVersion: 0,
    });
    expect(added).toMatchObject({ reserved: 0, available: 0, version: 1 });
    expect(await available(database.pool, 'unknown-colour')).toBe(false);
    await new PostgresAdminOrdersStore(database.pool).update(partlyMapped.id, {
      status: 'cancelled',
    });
    expect(await available(database.pool, 'unknown-colour')).toBe(true);
    expect(await position(inventory, 'unknown-colour')).toMatchObject({ available: 1, version: 2 });
  } finally {
    try {
      await database?.close();
      await legacy.end();
    } finally {
      await target.close();
    }
  }
});
