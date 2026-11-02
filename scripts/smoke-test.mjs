import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const directory = await mkdtemp(join(tmpdir(), 'vf-http-smoke-'));
const probe = createServer();
probe.listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const child = spawn(process.execPath, ['dist/main.js'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    DATABASE_DRIVER: 'sqlite',
    DATA_DIRECTORY: directory,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
child.stdout.on('data', (chunk) => {
  output += chunk;
});
child.stderr.on('data', (chunk) => {
  output += chunk;
});
const base = `http://127.0.0.1:${port}`;
const request = async (path, body) =>
  fetch(
    `${base}/api${path}`,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) {
      throw new Error(`API failed to start: ${output}`);
    }
    try {
      ready = (await request('/health')).ok;
    } catch {
      /* Wait for bounded local startup. */
    }
    if (ready) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, `API did not become ready: ${output}`);
  assert.deepEqual(await (await request('/health')).json(), { status: 'ok' });
  const catalog = await (await request('/products')).json();
  assert.equal(catalog.length, 4);
  assert.equal(catalog.filter((product) => product.category === 'knit').length, 2);
  assert.equal((await request(`/products/${catalog[0].slug}`)).status, 200);
  assert.equal((await request('/products/missing')).status, 404);
  assert.deepEqual(await (await request('/store-config')).json(), {
    currency: 'UAH',
    shippingPrice: 150,
    freeShippingFrom: 5000,
  });
  const contract = await (await request('/openapi.json')).json();
  assert.deepEqual(contract, JSON.parse(await readFile('openapi/openapi.json', 'utf8')));
  const order = {
    requestId: crypto.randomUUID(),
    customer: {
      name: 'Тестовый заказ',
      email: 'smoke@example.com',
      phone: '+380501234567',
      city: 'Киев',
      address: 'Тестовая улица 10',
    },
    items: [{ productId: 'vf-tee-01', size: 'M', quantity: 1 }],
  };
  const created = await request('/orders', order);
  assert.equal(created.status, 201);
  const receipt = await created.json();
  assert.equal(receipt.total, 1950);
  assert.equal(receipt.shipping, 150);
  assert.deepEqual(await (await request('/orders', order)).json(), receipt);
  assert.equal(
    (await request('/orders', { ...order, customer: { ...order.customer, city: 'Львов' } })).status,
    409,
  );
  const badBodies = [
    { items: order.items, requestId: crypto.randomUUID() },
    { ...order, customer: [] },
    { ...order, items: [{ ...order.items[0], price: 1 }] },
    { ...order, items: [{ ...order.items[0], quantity: 0 }] },
    { ...order, customer: { ...order.customer, name: '   ' } },
  ];
  for (const body of badBodies) {
    assert.equal((await request('/orders', body)).status, 400);
  }
  assert.equal((await request('/orders')).status, 404);
  assert.equal((await request('/newsletter', { email: 'bad', consent: true })).status, 400);
  assert.equal(
    (await request('/newsletter', { email: 'smoke@example.com', consent: false })).status,
    400,
  );
  for (const email of ['smoke@example.com', ' SMOKE@EXAMPLE.COM ']) {
    const response = await request('/newsletter', { email, consent: true });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { subscribed: true });
  }
  const database = new DatabaseSync(join(directory, 'vieux-fou.sqlite'), { readOnly: true });
  try {
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM newsletter').get().count, 1);
  } finally {
    database.close();
  }
  console.log(
    'Compiled Nest graph, HTTP validation/errors, OpenAPI, checkout/idempotency and real SQLite smoke passed',
  );
} finally {
  if (child.exitCode === null) {
    child.kill();
    await once(child, 'exit');
  }
  await rm(directory, { recursive: true, force: true });
}
