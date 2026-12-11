import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Pool } from 'pg';

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is required for explicit PostgreSQL integration tests');
}
const schema = `vf_test_${crypto.randomUUID().replaceAll('-', '')}`;
const admin = new Pool({
  connectionString: process.env.TEST_DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
const require = createRequire(import.meta.url);
const { openDatabase } = require('../dist/infrastructure/database/database.js');
const {
  PostgresOrdersRepository,
} = require('../dist/modules/orders/infrastructure/postgres-orders.repository.js');
const {
  PostgresNewsletterRepository,
} = require('../dist/modules/newsletter/infrastructure/postgres-newsletter.repository.js');
const { CreateOrderUseCase } = require('../dist/modules/orders/application/create-order.js');
const {
  StaticCatalogRepository,
} = require('../dist/modules/catalog/infrastructure/static-catalog.repository.js');
const {
  CryptoOrderIdentity,
} = require('../dist/modules/orders/infrastructure/crypto-order-identity.js');
const { Sql } = require('../dist/infrastructure/database/sql.js');
let database;
let app;
let schemaCreated = false;
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const settings = { url: url.toString(), poolSize: 4 };
  database = await openDatabase(settings);
  const useCase = new CreateOrderUseCase(
    new StaticCatalogRepository(),
    new PostgresOrdersRepository(database.pool),
    new CryptoOrderIdentity(),
  );
  const order = {
    requestId: crypto.randomUUID(),
    customer: {
      name: 'Integration',
      email: 'test@example.com',
      phone: '+380501234567',
      city: 'Киев',
      address: 'Тестовая 10',
    },
    items: [{ productId: 'vf-tee-01', size: 'M', quantity: 1 }],
  };
  const results = await Promise.all(Array.from({ length: 8 }, () => useCase.execute(order)));
  for (const receipt of results) {
    assert.deepEqual(receipt, results[0]);
  }
  const changed = { ...order, customer: { ...order.customer, city: 'Львов' } };
  await assert.rejects(useCase.execute(changed), (error) => error.code === 'conflict');
  const newsletter = new PostgresNewsletterRepository(database.pool);
  await Promise.all(
    Array.from({ length: 4 }, () =>
      newsletter.subscribe('test@example.com', new Date().toISOString()),
    ),
  );
  assert.equal(
    (await database.pool.query('SELECT COUNT(*)::int AS count FROM orders')).rows[0].count,
    1,
  );
  assert.equal(
    (await database.pool.query('SELECT COUNT(*)::int AS count FROM newsletter')).rows[0].count,
    1,
  );
  await database.close();
  database = await openDatabase(settings);
  assert.deepEqual(
    (await new PostgresOrdersRepository(database.pool).findByRequest(order.requestId)).receipt,
    results[0],
  );
  assert.deepEqual(
    (await database.pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows,
    [
      { version: '001_initial.sql' },
      { version: '002_prepared_fitting.sql' },
      { version: '003_checkout_payments.sql' },
      { version: '004_admin_auth.sql' },
      { version: '005_admin_fulfillment.sql' },
      { version: '006_admin_catalog.sql' },
      { version: '007_catalog_models.sql' },
      { version: '008_inventory.sql' },
      { version: '009_notifications.sql' },
    ],
  );
  const sql = new Sql(database);
  await assert.rejects(
    sql.batch([
      {
        sql: 'INSERT INTO newsletter VALUES (?, ?)',
        values: ['rollback@example.test', new Date().toISOString()],
      },
      { sql: 'INSERT INTO missing_table VALUES (?)', values: ['fail'] },
    ]),
  );
  assert.equal(
    (
      await database.pool.query('SELECT COUNT(*)::int AS count FROM newsletter WHERE email=$1', [
        'rollback@example.test',
      ])
    ).rows[0].count,
    0,
  );
  process.env.DATABASE_DRIVER = 'postgres';
  process.env.DATABASE_URL = url.toString();
  const { createApplication } = require('../dist/bootstrap.js');
  const created = await createApplication();
  app = created.app;
  await app.listen(0, '127.0.0.1');
  const response = await fetch(`${await app.getUrl()}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(order),
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), results[0]);
  console.log(
    'Real PostgreSQL migrations, race-safe adapters, restart/retry and compiled Nest composition passed',
  );
} finally {
  if (app) {
    await app.close();
  }
  if (database) {
    await database.close();
  }
  if (schemaCreated) {
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  }
  await admin.end();
}
