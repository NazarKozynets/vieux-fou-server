import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { testDatabase } from './lib/test-database.mjs';

// Exercise the compiled production graph. External hosts are fixture-only: this
// check cannot create a shipment, contact a bank or charge a real card.
const target = await testDatabase();
const originalFetch = globalThis.fetch;
const adminOrigin = 'https://crm.example.test';
const adminPassword = `Synthetic-checkout-${randomUUID()}`;
const require = createRequire(import.meta.url);
const {
  createAdminPasswordHash,
} = require('../dist/modules/admin-auth/infrastructure/admin-credentials.js');
const cityId = '11111111-1111-4111-8111-111111111111';
const branchId = '22222222-2222-4222-8222-222222222222';
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const invoices = new Map();
const liqpayEvents = new Map();
let creates = 0;
let courierOnline = true;
Object.assign(process.env, {
  DATABASE_URL: target.url,
  DATABASE_DRIVER: 'postgres',
  NOVA_POSHTA_API_KEY: 'synthetic-nova-key',
  UKRPOSHTA_BEARER_TOKEN: 'synthetic-ukr-key',
  MONOBANK_TOKEN: 'synthetic-mono-key',
  LIQPAY_PUBLIC_KEY: 'synthetic-merchant',
  LIQPAY_PRIVATE_KEY: 'synthetic-secret',
  PAYMENT_PUBLIC_API_URL: 'https://api.example.test/api',
  PAYMENT_RETURN_URL: 'https://shop.example.test/?payment=return',
  PAYMENT_TEST_MODE: 'false',
  ADMIN_ORIGIN: adminOrigin,
  ADMIN_PASSWORD_HASH: await createAdminPasswordHash(adminPassword),
});

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === 'api.novaposhta.ua') {
    if (!courierOnline) {
      return new Response('', { status: 503 });
    }
    const body = JSON.parse(String(init.body));
    return Response.json({
      success: true,
      data: [
        body.calledMethod === 'getCities'
          ? { Ref: cityId, Description: 'Тестове місто', AreaDescription: 'Тестова область' }
          : {
              Ref: branchId,
              CityRef: cityId,
              Description: 'Тестове відділення №1',
              ShortAddress: 'вул. Тестова, 1',
              WarehouseStatus: 'Working',
              CategoryOfWarehouse: 'Branch',
            },
      ],
      info: { totalCount: 1 },
    });
  }
  if (url.hostname === 'api.monobank.ua') {
    if (url.pathname.endsWith('/pubkey')) {
      return Response.json({ key: Buffer.from(publicPem).toString('base64') });
    }
    if (url.pathname.endsWith('/create')) {
      creates++;
      const body = JSON.parse(String(init.body));
      const invoice = {
        invoiceId: `synthetic_${creates}`,
        reference: body.merchantPaymInfo.reference,
        amount: body.amount,
        ccy: 980,
        status: 'created',
        createdDate: '2026-11-02T00:00:00Z',
        modifiedDate: '2026-11-02T00:00:00Z',
      };
      invoices.set(invoice.invoiceId, invoice);
      return Response.json({
        invoiceId: invoice.invoiceId,
        pageUrl: `https://pay.mbnk.biz/${invoice.invoiceId}`,
      });
    }
    if (url.pathname.endsWith('/status')) {
      const invoice = invoices.get(url.searchParams.get('invoiceId'));
      return invoice ? Response.json(invoice) : new Response('', { status: 404 });
    }
  }
  if (url.hostname === 'www.liqpay.ua' && url.pathname === '/api/request') {
    const form = new URLSearchParams(String(init.body));
    const request = JSON.parse(Buffer.from(form.get('data'), 'base64').toString('utf8'));
    return Response.json(liqpayEvents.get(request.order_id) ?? { result: 'error' });
  }
  // Use only the saved original fetch for loopback HTTP requests; unexpected
  // external calls fail closed rather than leaking synthetic credentials.
  throw new Error(`Unexpected fixture provider host/path: ${url.hostname}${url.pathname}`);
};

let app;
try {
  const { createApplication } = require('../dist/bootstrap.js');
  ({ app } = await createApplication());
  await app.listen(0, '127.0.0.1');
  const base = `${await app.getUrl()}/api`;
  const get = (path) => originalFetch(base + path);
  const post = (path, body) =>
    originalFetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const monoCallback = (invoice) => {
    // Re-serializing the formatted body would invalidate the signature.
    const raw = JSON.stringify(invoice, null, 2);
    const signature = sign('sha256', Buffer.from(raw), privateKey).toString('base64');
    return originalFetch(base + '/payments/webhooks/monobank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sign': signature },
      body: raw,
    });
  };
  const signedLiqPay = (event) => {
    liqpayEvents.set(event.order_id, event);
    const data = Buffer.from(JSON.stringify(event)).toString('base64');
    const signature = createHash('sha3-256')
      .update(process.env.LIQPAY_PRIVATE_KEY + data + process.env.LIQPAY_PRIVATE_KEY)
      .digest('base64');
    return originalFetch(base + '/payments/webhooks/liqpay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data, signature }),
    });
  };

  const login = await originalFetch(base + '/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: adminOrigin },
    body: JSON.stringify({ password: adminPassword }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';', 1)[0];
  const ownerRequest = (path, method, body) =>
    originalFetch(base + path, {
      method,
      headers: {
        origin: adminOrigin,
        cookie,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const inventory = async (id) => {
    const response = await ownerRequest(`/admin/inventory/${id}`, 'GET');
    assert.equal(response.status, 200);
    return (await response.json()).items.find((position) => position.size === 'M');
  };
  const setPhysical = async (id, physical) => {
    const { version: expectedVersion } = await inventory(id);
    const response = await ownerRequest(`/admin/inventory/${id}/M`, 'PATCH', {
      physical,
      expectedVersion,
    });
    assert.equal(response.status, 200);
  };
  await setPhysical('vf-tee-01', 8);
  const options = await (await get('/payments/options')).json();
  assert.ok(options.methods.every((method) => method.available));
  assert.equal(
    (await (await get('/delivery/cities?carrier=nova_poshta&q=Тест')).json()).items[0].id,
    cityId,
  );
  assert.equal(
    (await (await get(`/delivery/branches?carrier=nova_poshta&cityId=${cityId}`)).json()).items[0]
      .id,
    branchId,
  );
  const order = (paymentMethod, productId = 'vf-tee-01') => ({
    requestId: crypto.randomUUID(),
    paymentMethod,
    delivery: { country: 'UA', carrier: 'nova_poshta', cityId, branchId },
    customer: {
      name: 'Synthetic Buyer',
      email: 'synthetic@example.test',
      phone: '+380501234567',
      city: 'Untrusted city',
      address: 'Untrusted address',
    },
    items: [{ productId, size: 'M', quantity: 1 }],
  });
  const mono = order('monobank');
  const saved = await post('/orders', mono);
  assert.equal(saved.status, 201);
  const receipt = await saved.json();
  assert.equal(receipt.status, 'placed');
  assert.equal(receipt.delivery.cityName, 'Тестове місто');
  assert.ok(!JSON.stringify(receipt).includes('synthetic@example.test'));
  assert.deepEqual(
    await (await post('/orders/receipt', { requestId: mono.requestId })).json(),
    receipt,
  );
  assert.equal((await post('/orders/receipt', { requestId: crypto.randomUUID() })).status, 404);
  assert.equal(
    (await post('/orders/receipt', { requestId: mono.requestId, customer: {} })).status,
    400,
  );
  courierOnline = false;
  assert.deepEqual(await (await post('/orders', mono)).json(), receipt);
  assert.equal((await post('/orders', { ...mono, paymentMethod: 'cod' })).status, 409);
  courierOnline = true;
  const sessions = await Promise.all(
    Array.from({ length: 6 }, async () => {
      const response = await post('/payments/session', { requestId: mono.requestId });
      assert.equal(response.status, 200);
      return response.json();
    }),
  );
  assert.equal(creates, 1);
  assert.ok(sessions.every((session) => ['creating', 'pending'].includes(session.status)));
  const invoice = [...invoices.values()][0];
  invoice.status = 'success';
  invoice.finalAmount = invoice.amount;
  invoice.modifiedDate = '2026-11-02T00:00:01Z';
  const raw = JSON.stringify(invoice, null, 2);
  const signature = sign('sha256', Buffer.from(raw), privateKey).toString('base64');
  assert.equal((await monoCallback(invoice)).status, 200);
  assert.equal((await monoCallback(invoice)).status, 200);
  assert.equal(
    (await (await post('/payments/status', { requestId: mono.requestId })).json()).status,
    'paid',
  );
  assert.equal(
    (
      await originalFetch(base + '/payments/webhooks/monobank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sign': signature },
        body: JSON.stringify({ ...invoice, amount: 1 }),
      })
    ).status,
    400,
  );
  assert.equal(
    (await post('/payments/session', { requestId: mono.requestId, amount: 1 })).status,
    400,
  );
  assert.equal((await post('/payments/status', { requestId: crypto.randomUUID() })).status, 404);

  const liq = order('liqpay');
  const liqOrder = await post('/orders', liq);
  assert.equal(liqOrder.status, 201);
  const liqReceipt = await liqOrder.json();
  const liqSession = await (await post('/payments/session', { requestId: liq.requestId })).json();
  assert.equal(liqSession.checkout.kind, 'form');
  const data = JSON.parse(Buffer.from(liqSession.checkout.fields.data, 'base64').toString('utf8'));
  assert.equal(data.version, 7);
  assert.equal(
    new Date(data.expired_date.replace(' ', 'T') + 'Z').toISOString(),
    liqSession.expiresAt,
  );
  const liqCallback = {
    ...data,
    status: 'success',
    payment_id: 'synthetic_liqpay',
    end_date: Date.now(),
  };
  assert.equal((await signedLiqPay(liqCallback)).status, 200);
  // Read the saved truth directly through the use case; don't make an unrelated
  // upstream status request in this fixture after a valid callback.
  const { Payments } = createRequire(import.meta.url)(
    '../dist/modules/payments/application/payments.js',
  );
  const payments = app.get(Payments);
  const liqReplay = await payments.session(liq.requestId);
  assert.equal(liqReplay.status, 'paid');
  const cod = order('cod');
  assert.equal((await post('/orders', cod)).status, 201);
  const codSession = await (await post('/payments/session', { requestId: cod.requestId })).json();
  assert.deepEqual(codSession, { status: 'cod_due', provider: 'cod' });
  assert.equal(
    (await post('/orders', { ...order('cod'), delivery: { ...cod.delivery, country: 'PL' } }))
      .status,
    400,
  );
  assert.equal((await post('/orders', { ...order('cod'), delivery: undefined })).status, 400);

  const catalog = await (await get('/products')).json();
  const black = catalog.find((product) => product.id === 'vf-tee-01');
  const white = catalog.find((product) => product.id === 'vf-tee-02');
  assert.ok(black.modelId);
  assert.equal(black.modelId, white.modelId);
  assert.ok(white.sizes.includes('M'));
  assert.equal(white.availability.find((entry) => entry.size === 'M').available, false);
  const blackStock = await inventory(black.id);
  assert.equal(blackStock.reserved, 3);

  await setPhysical(white.id, 1);
  const buyers = [order('monobank', white.id), order('monobank', white.id)];
  const racingReceipts = [];
  for (const buyer of buyers) {
    const response = await post('/orders', buyer);
    assert.equal(response.status, 201);
    racingReceipts.push(await response.json());
  }
  const priorCreates = creates;
  const attempts = await Promise.all(
    buyers.map((buyer) => post('/payments/session', { requestId: buyer.requestId })),
  );
  assert.deepEqual(attempts.map((attempt) => attempt.status).sort(), [200, 409]);
  assert.equal(creates, priorCreates + 1);
  const winner = attempts.findIndex((attempt) => attempt.status === 200);
  const winning = buyers[winner];
  assert.equal((await post('/payments/session', { requestId: winning.requestId })).status, 200);
  assert.equal(creates, priorCreates + 1);
  const lastWhite = await inventory(white.id);
  assert.equal(lastWhite.physical, 1);
  assert.equal(lastWhite.reserved, 1);
  assert.equal(lastWhite.available, 0);
  assert.equal((await inventory(black.id)).available, blackStock.available);

  const journal = await ownerRequest('/admin/notifications?kind=payment.paid', 'GET');
  assert.equal(journal.status, 200);
  const notifications = await journal.json();
  assert.equal(notifications.items.filter((item) => item.orderId === receipt.id).length, 1);

  const cancelled = await ownerRequest(`/admin/orders/${receipt.id}`, 'PATCH', {
    status: 'cancelled',
  });
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).paymentStatus, 'paid');
  const released = await inventory(black.id);
  assert.equal(released.physical, blackStock.physical);
  assert.equal(released.reserved, blackStock.reserved - 1);
  assert.equal(released.available, blackStock.available + 1);

  const winningInvoice = invoices.get(`synthetic_${creates}`);
  assert.equal((await monoCallback(winningInvoice)).status, 200);
  const pending = await payments.session(winning.requestId);
  assert.equal(pending.expiresAt, '2026-11-03T00:00:00.000Z');
  assert.equal((await inventory(white.id)).reserved, 1);
  assert.equal(
    (
      await ownerRequest(`/admin/orders/${racingReceipts[winner].id}`, 'PATCH', {
        status: 'cancelled',
      })
    ).status,
    200,
  );
  assert.equal((await inventory(white.id)).reserved, 1);
  winningInvoice.status = 'expired';
  winningInvoice.modifiedDate = '2026-11-03T00:00:00Z';
  const {
    PaymentReconciliationWorker,
  } = require('../dist/modules/payments/infrastructure/payment-reconciliation.worker.js');
  await app.get(PaymentReconciliationWorker).tick();
  assert.equal((await inventory(white.id)).reserved, 0);
  assert.equal((await inventory(white.id)).available, 1);

  assert.equal(
    (
      await signedLiqPay({
        ...liqCallback,
        status: 'reversed',
        end_date: liqCallback.end_date + 1,
      })
    ).status,
    200,
  );
  const reversedCancellation = await ownerRequest(`/admin/orders/${liqReceipt.id}`, 'PATCH', {
    status: 'cancelled',
  });
  assert.equal(reversedCancellation.status, 200);
  assert.equal((await reversedCancellation.json()).paymentStatus, 'reversed');
  assert.equal((await inventory(black.id)).reserved, 1);
  console.log(
    'Compiled checkout: reservations, last-unit race, deadline, bank reconciliation, COD and notifications passed',
  );
} finally {
  if (app) {
    await app.close();
  }
  globalThis.fetch = originalFetch;
  await target.close();
}
