import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import pg from 'pg';
import { testDatabase } from './lib/test-database.mjs';

const require = createRequire(import.meta.url);
const { createApplication } = require('../dist/bootstrap.js');
const {
  createAdminPasswordHash,
} = require('../dist/modules/admin-auth/infrastructure/admin-credentials.js');
const origin = 'https://crm.example.test';
const password = `Synthetic-owner-${randomUUID()}`;
const adminHash = await createAdminPasswordHash(password);
const target = await testDatabase();
const pool = new pg.Pool({ connectionString: target.url, max: 1 });
const product = {
  slug: 'crm-smoke-knit',
  name: 'Тестовий светр',
  category: 'knit',
  price: 1800,
  color: 'Графіт',
  colorHex: '#202e35',
  image: '/images/catalog/synthetic.webp',
  description: 'Товар для ізольованої перевірки',
  composition: 'Умовний склад',
  fit: 'Умовний крій',
  sizes: ['M'],
  active: true,
};
const legacyProduct = { ...product, id: 'crm-smoke-old-knit', slug: 'crm-smoke-old-knit' };
const escapedProduct = {
  ...legacyProduct,
  id: 'crm-smoke-legacy-escape',
  slug: 'crm-smoke-legacy-escape',
  name: 'Старий\u0000товар',
};
const orderId = randomUUID();
const requestId = randomUUID();
const codId = randomUUID();
const removedSizeCodId = randomUUID();
const buyer = {
  name: 'Тестовий покупець',
  email: 'crm-smoke@example.test',
  phone: '+380501234567',
  city: 'Тестове місто',
  address: 'Тестова адреса',
};
const receipt = {
  id: orderId,
  number: 'VF-CRM-SMOKE',
  subtotal: product.price,
  shipping: 0,
  total: product.price,
  currency: 'UAH',
  status: 'placed',
  paymentMethod: 'monobank',
  items: [
    {
      productId: legacyProduct.id,
      size: 'M',
      quantity: 1,
      name: product.name,
      unitPrice: product.price,
    },
  ],
  createdAt: new Date().toISOString(),
};
let app;

async function seedLegacyCatalogAndOrders() {
  const migrations = new URL(
    '../src/infrastructure/database/migrations/postgres/',
    import.meta.url,
  );
  const releases = (await readdir(migrations)).filter((file) => /^00[1-6]_.*\.sql$/.test(file));
  assert.equal(releases.length, 6);
  await pool.query(
    'CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL)',
  );
  for (const version of releases.sort()) {
    await pool.query(await readFile(new URL(version, migrations), 'utf8'));
    await pool.query('INSERT INTO schema_migrations VALUES ($1, now())', [version]);
  }
  for (const item of [legacyProduct, escapedProduct]) {
    await pool.query('INSERT INTO catalog (id, slug, payload) VALUES ($1, $2, $3)', [
      item.id,
      item.slug,
      JSON.stringify(item),
    ]);
  }

  const codReceipt = { ...receipt, id: codId, number: 'VF-CRM-COD', paymentMethod: 'cod' };
  const fixtures = [
    { receipt, requestId, buyer, status: 'paid', testMode: false },
    {
      receipt: codReceipt,
      requestId: randomUUID(),
      buyer: { ...buyer, name: 'Покупець COD' },
      status: 'cod_due',
      testMode: true,
    },
    {
      receipt: {
        ...codReceipt,
        id: removedSizeCodId,
        number: 'VF-CRM-OLD-SIZE',
        items: [{ ...receipt.items[0], size: 'L' }],
      },
      requestId: randomUUID(),
      buyer: { ...buyer, name: 'Покупець старого розміру' },
    },
  ];
  for (const fixture of fixtures) {
    await pool.query(
      'INSERT INTO orders (id, request_id, fingerprint, receipt, customer, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [
        fixture.receipt.id,
        fixture.requestId,
        'synthetic-crm-smoke',
        fixture.receipt,
        fixture.buyer,
        receipt.createdAt,
      ],
    );
    if (!fixture.status) {
      continue;
    }
    await pool.query(
      'INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode) VALUES ($1, $2, $3, $4, $5, $6)',
      [
        fixture.receipt.id,
        fixture.receipt.number,
        fixture.receipt.paymentMethod,
        receipt.total * 100,
        fixture.status,
        fixture.testMode,
      ],
    );
  }
}

try {
  Object.assign(process.env, {
    DATABASE_URL: target.url,
    ADMIN_ORIGIN: origin,
    ADMIN_PASSWORD_HASH: adminHash,
    MONOBANK_TOKEN: '',
    LIQPAY_PUBLIC_KEY: '',
    LIQPAY_PRIVATE_KEY: '',
  });
  await seedLegacyCatalogAndOrders();

  const created = await createApplication();
  app = created.app;
  await app.listen(0, '127.0.0.1');
  const base = `${await app.getUrl()}/api`;

  async function request(path, { method = 'GET', body, cookie, source = origin } = {}) {
    return fetch(base + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(source ? { origin: source } : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  for (const path of [
    '/admin/auth/session',
    '/admin/overview',
    '/admin/orders',
    '/admin/catalog',
    '/admin/inventory/vf-tee-01',
    '/admin/notifications',
  ]) {
    assert.equal((await request(path)).status, 401, path);
  }

  const publicSpec = await (await request('/openapi.json')).json();
  assert.ok(publicSpec.paths['/api/products']);
  assert.ok(!Object.keys(publicSpec.paths).some((path) => path.startsWith('/api/admin')));
  assert.ok(created.adminDocument.paths['/api/admin/orders']);
  assert.ok(
    Object.keys(created.adminDocument.paths).every((path) => path.startsWith('/api/admin')),
  );

  const malformed = await fetch(base + '/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get('cache-control') ?? '', /\bno-store\b/);
  const preflight = await fetch(base + '/admin/auth/login', {
    method: 'OPTIONS',
    headers: {
      origin: 'http://127.0.0.1:3001',
      'access-control-request-method': 'POST',
    },
  });
  assert.match(preflight.headers.get('cache-control') ?? '', /\bno-store\b/);

  const login = await request('/admin/auth/login', { method: 'POST', body: { password } });
  assert.equal(login.status, 200);
  const sessionCookie = login.headers.get('set-cookie');
  assert.match(sessionCookie ?? '', /;\s*HttpOnly\b/i);
  assert.match(sessionCookie, /;\s*SameSite=Strict\b/i);
  assert.match(sessionCookie, /;\s*Secure\b/i);
  assert.deepEqual(await login.json(), { authenticated: true });
  const cookie = sessionCookie.split(';', 1)[0];
  assert.equal((await request('/admin/auth/session', { cookie })).status, 200);

  const createProduct = await request('/admin/catalog', { method: 'POST', body: product, cookie });
  assert.equal(createProduct.status, 201);
  const { id: productId } = await createProduct.json();
  const publicProductPath = `/products/${product.slug}`;
  const published = await request(publicProductPath);
  assert.equal(published.status, 200);
  assert.equal((await published.json()).price, product.price);
  const legacyCatalog = await request('/products');
  assert.equal(legacyCatalog.status, 200);
  const oldProduct = (await legacyCatalog.json()).find(({ id }) => id === escapedProduct.id);
  assert.deepEqual(oldProduct.availability, [{ size: 'M', available: false }]);
  const escapedStock = await request(`/admin/inventory/${escapedProduct.id}`, { cookie });
  assert.equal(escapedStock.status, 200);
  assert.deepEqual(await escapedStock.json(), { items: [] });

  const forbidden = await request(`/admin/catalog/${productId}`, {
    method: 'PATCH',
    body: { ...product, active: false },
    cookie,
    source: null,
  });
  assert.equal(forbidden.status, 403);
  assert.equal((await request(publicProductPath)).status, 200);

  const stockPath = `/admin/inventory/${legacyProduct.id}`;
  const restoredSize = await request(`/admin/catalog/${legacyProduct.id}`, {
    method: 'PATCH',
    body: { ...product, slug: legacyProduct.slug, sizes: ['M', 'L'] },
    cookie,
  });
  assert.equal(restoredSize.status, 200);
  const migratedStock = await request(stockPath, { cookie });
  assert.equal(migratedStock.status, 200);
  const oldSize = (await migratedStock.json()).items.find((item) => item.size === 'L');
  assert.equal(oldSize.physical, null);
  assert.equal(oldSize.reserved, 1);
  assert.equal(oldSize.available, 0);
  const readStock = async () => {
    const response = await request(stockPath, { cookie });
    assert.equal(response.status, 200);
    return (await response.json()).items.find((item) => item.size === 'M');
  };
  const initial = await readStock();
  assert.equal(initial.physical, null);
  assert.equal(initial.reserved, 2);
  assert.equal(initial.available, 0);
  const configured = await request(stockPath + '/M', {
    method: 'PATCH',
    body: { physical: 2, expectedVersion: initial.version },
    cookie,
  });
  assert.equal(configured.status, 200);
  assert.equal((await configured.json()).available, 0);

  const list = await request('/admin/orders?q=VF-CRM-SMOKE&payment=paid', { cookie });
  assert.equal(list.status, 200);
  const { items } = await list.json();
  assert.deepEqual(
    items.map((item) => item.id),
    [orderId],
  );
  assert.equal(items[0].paymentStatus, 'paid');
  assert.equal(items[0].fulfillmentStatus, 'new');
  const search = await request('/admin/orders?q=' + encodeURIComponent('тестовий'), { cookie });
  assert.equal(search.status, 200);
  assert.deepEqual(
    (await search.json()).items.map((item) => item.id),
    [orderId],
  );

  const orderPath = `/admin/orders/${orderId}`;
  const detail = await request(orderPath, { cookie });
  assert.equal(detail.status, 200);
  assert.match(detail.headers.get('cache-control') ?? '', /\bno-store\b/);
  const saved = await detail.json();
  assert.equal(saved.customer.email, buyer.email);
  assert.equal(saved.receipt.items[0].unitPrice, product.price);
  const savedText = JSON.stringify(saved);
  assert.ok(!savedText.includes(requestId));
  assert.ok(!savedText.includes('synthetic-crm-smoke'));

  for (const status of ['processing', 'ready']) {
    const response = await request(orderPath, { method: 'PATCH', body: { status }, cookie });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).fulfillmentStatus, status);
  }
  const missingTracking = await request(orderPath, {
    method: 'PATCH',
    body: { status: 'shipped' },
    cookie,
  });
  assert.equal(missingTracking.status, 409);
  const shipped = await request(orderPath, {
    method: 'PATCH',
    body: { status: 'shipped', trackingNumber: 'SYNTHETIC-0001' },
    cookie,
  });
  assert.equal(shipped.status, 200);
  assert.equal((await shipped.json()).trackingNumber, 'SYNTHETIC-0001');
  assert.equal((await readStock()).physical, 1);
  assert.equal((await readStock()).reserved, 1);
  const codPath = `/admin/orders/${codId}`;
  const cod = await request(codPath, { cookie });
  assert.equal(cod.status, 200);
  const codOrder = await cod.json();
  assert.equal(codOrder.paymentStatus, 'cod_due');
  assert.equal(codOrder.paymentTestMode, false);
  for (const status of ['processing', 'ready', 'shipped']) {
    const response = await request(codPath, {
      method: 'PATCH',
      body: status === 'shipped' ? { status, trackingNumber: 'SYNTHETIC-0002' } : { status },
      cookie,
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).paymentStatus, 'cod_due');
  }

  const overview = await request('/admin/overview', { cookie });
  assert.equal(overview.status, 200);
  const stats = await overview.json();
  assert.equal(stats.orderCount, 3);
  assert.equal(stats.paidOrderCount, 1);
  assert.equal(stats.paidTotal, product.price);
  assert.equal((await readStock()).physical, 0);
  assert.equal((await readStock()).reserved, 0);

  const returnBody = {
    requestId: randomUUID(),
    items: [{ productId: legacyProduct.id, size: 'M', quantity: 1, sellable: true }],
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const accepted = await request(orderPath + '/returns', {
      method: 'POST',
      body: returnBody,
      cookie,
    });
    assert.ok(accepted.status === 200 || accepted.status === 201);
  }
  assert.equal((await readStock()).physical, 1);
  assert.equal((await readStock()).available, 1);

  const hidden = await request(`/admin/catalog/${productId}`, {
    method: 'PATCH',
    body: { ...product, price: 2000, active: false },
    cookie,
  });
  assert.equal(hidden.status, 200);
  assert.equal((await request(publicProductPath)).status, 404);
  const recovered = await request('/orders/receipt', { method: 'POST', body: { requestId } });
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).total, product.price);

  const logout = await request('/admin/auth/session', { method: 'DELETE', cookie });
  assert.equal(logout.status, 204);
  assert.equal((await request(orderPath, { cookie })).status, 401);
  console.log(
    'Admin sign-in, legacy stock migration, order fulfillment, idempotent return and receipt replay passed',
  );
} finally {
  try {
    await app?.close();
  } finally {
    await pool.end();
    await target.close();
  }
}
