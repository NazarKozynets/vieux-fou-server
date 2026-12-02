import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { testDatabase } from './lib/test-database.mjs';

// Exercise the compiled production graph. External hosts are fixture-only: this
// check cannot create a shipment, contact a bank or charge a real card.
const target = await testDatabase();
const originalFetch = globalThis.fetch;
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
  const { createApplication } = createRequire(import.meta.url)('../dist/bootstrap.js');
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
  const order = (paymentMethod) => ({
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
    items: [{ productId: 'vf-tee-01', size: 'M', quantity: 1 }],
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
  // Deliberate formatting makes a reserialized JSON body have a different signature.
  const raw = JSON.stringify(invoice, null, 2);
  const signature = sign('sha256', Buffer.from(raw), privateKey).toString('base64');
  const callback = () =>
    originalFetch(base + '/payments/webhooks/monobank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sign': signature },
      body: raw,
    });
  assert.equal((await callback()).status, 200);
  assert.equal((await callback()).status, 200);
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
  assert.equal((await post('/orders', liq)).status, 201);
  const liqSession = await (await post('/payments/session', { requestId: liq.requestId })).json();
  assert.equal(liqSession.checkout.kind, 'form');
  const data = JSON.parse(Buffer.from(liqSession.checkout.fields.data, 'base64').toString('utf8'));
  assert.equal(data.version, 7);
  const liqCallback = {
    ...data,
    status: 'success',
    payment_id: 'synthetic_liqpay',
    end_date: Date.now(),
  };
  liqpayEvents.set(liqCallback.order_id, liqCallback);
  const liqData = Buffer.from(JSON.stringify(liqCallback)).toString('base64');
  const liqSignature = createHash('sha3-256')
    .update(process.env.LIQPAY_PRIVATE_KEY + liqData + process.env.LIQPAY_PRIVATE_KEY)
    .digest('base64');
  const liqResponse = await originalFetch(base + '/payments/webhooks/liqpay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: liqData, signature: liqSignature }),
  });
  assert.equal(liqResponse.status, 200);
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
  console.log(
    'Compiled checkout: official-directory fixtures, saved snapshots/replay, one bank invoice, raw/form signatures, confirmed bank state and COD passed',
  );
} finally {
  if (app) {
    await app.close();
  }
  globalThis.fetch = originalFetch;
  await target.close();
}
