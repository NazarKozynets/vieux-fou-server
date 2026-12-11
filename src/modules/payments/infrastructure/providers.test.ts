import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LiqPayGateway, MonobankGateway, verifyMonoSignature } from './providers';
import { readPaymentConfig } from './payment-config';

const config = readPaymentConfig({
  MONOBANK_TOKEN: 'synthetic-token',
  LIQPAY_PUBLIC_KEY: 'synthetic-public',
  LIQPAY_PRIVATE_KEY: 'synthetic-private',
  PAYMENT_PUBLIC_API_URL: 'https://api.example.test/api',
  PAYMENT_RETURN_URL: 'https://example.test/checkout',
});

describe('payment provider trust boundaries', () => {
  it('signs hosted LiqPay POST with current SHA3-256 and authoritative amount', async () => {
    const gateway = new LiqPayGateway(config);
    const result = await gateway.create({ reference: 'vf_order', amount: 12300 });
    expect(result.checkout.kind).toBe('form');
    const fields = result.checkout.fields!;
    expect(fields.signature).toBe(
      createHash('sha3-256')
        .update(`synthetic-private${fields.data}synthetic-private`)
        .digest('base64'),
    );
    const payload = JSON.parse(Buffer.from(fields.data, 'base64').toString());
    expect(payload).toMatchObject({
      version: 7,
      amount: '123.00',
      currency: 'UAH',
      order_id: 'vf_order',
      action: 'pay',
    });
    expect(result.checkout.url).toBe('https://www.liqpay.ua/api/3/checkout');
  });

  it('rejects tampered LiqPay callbacks, wrong merchant and sandbox success', async () => {
    let authoritative: Record<string, unknown> = {};
    const http: typeof fetch = async () => Response.json(authoritative);
    const gateway = new LiqPayGateway(config, http);
    const callback = (overrides = {}) => {
      authoritative = {
        public_key: 'synthetic-public',
        action: 'pay',
        amount: 123,
        currency: 'UAH',
        order_id: 'vf_order',
        payment_id: 12,
        status: 'success',
        ...overrides,
      };
      const data = Buffer.from(JSON.stringify(authoritative)).toString('base64');
      const signature = createHash('sha3-256')
        .update(`synthetic-private${data}synthetic-private`)
        .digest('base64');
      return { data, signature };
    };
    expect((await gateway.verifyWebhook(callback())).status).toBe('paid');
    for (const status of ['failure', 'try_again']) {
      const state = await gateway.verifyWebhook(callback({ status }));
      expect(state.status).toBe('failed');
      expect(state.closedUnpaid).toBeUndefined();
    }
    expect((await gateway.verifyWebhook(callback({ status: 'wait_compensation' }))).status).toBe(
      'paid',
    );
    expect(
      (await gateway.verifyWebhook(callback({ status: 'wait_compensation', sandbox: 1 }))).status,
    ).not.toBe('paid');
    expect(
      (
        await new LiqPayGateway({ ...config, testMode: true }, http).verifyWebhook(
          callback({ status: 'wait_compensation' }),
        )
      ).status,
    ).not.toBe('paid');
    await expect(gateway.verifyWebhook({ ...callback(), signature: 'wrong' })).rejects.toThrow();
    await expect(gateway.verifyWebhook(callback({ public_key: 'another' }))).rejects.toThrow();
    expect((await gateway.verifyWebhook(callback({ status: 'sandbox' }))).status).not.toBe('paid');
    expect((await gateway.verifyWebhook(callback({ sandbox: 1 }))).status).not.toBe('paid');
  });

  it('verifies Mono signatures against exact bytes rather than reserialized JSON', () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const raw = Buffer.from('{ "amount": 12300 }');
    const signature = sign('sha256', raw, keys.privateKey).toString('base64');
    const key = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    expect(verifyMonoSignature(raw, signature, key)).toBe(true);
    expect(verifyMonoSignature(Buffer.from('{"amount":12300}'), signature, key)).toBe(false);
  });

  it.each([
    { state: 'expired', finalAmount: undefined, modifiedDate: 20, closed: undefined },
    { state: 'expired', finalAmount: 100, modifiedDate: 20, closed: undefined },
    { state: 'expired', finalAmount: 0, modifiedDate: undefined, closed: undefined },
    { state: 'failure', finalAmount: 0, modifiedDate: 20, closed: undefined },
    { state: 'expired', finalAmount: 0, modifiedDate: 20, closed: true },
  ])(
    'requires authoritative proof of zero debit for Mono $state ($finalAmount, $modifiedDate)',
    async ({ state, finalAmount, modifiedDate, closed }) => {
      const gateway = new MonobankGateway(config, async () =>
        Response.json({
          invoiceId: 'invoice-one',
          reference: 'vf_order',
          amount: 12300,
          ccy: 980,
          status: state,
          finalAmount,
          modifiedDate,
        }),
      );
      const result = await gateway.status({
        orderId: 'order',
        reference: 'vf_order',
        amount: 12300,
        provider: 'monobank',
        providerId: 'invoice-one',
        status: 'pending',
        providerTime: 0,
        testMode: false,
      });
      expect(result?.closedUnpaid).toBe(closed);
    },
  );

  it('uses Mono creation time and verifies unpaid expiration at the documented deadline', async () => {
    const gateway = new MonobankGateway(config, async () =>
      Response.json({
        invoiceId: 'invoice-one',
        reference: 'vf_order',
        amount: 12300,
        ccy: 980,
        status: 'expired',
        createdDate: '2026-11-02T00:00:00Z',
        modifiedDate: '2026-11-03T00:00:00Z',
      }),
    );
    expect(
      await gateway.status({
        orderId: 'order',
        reference: 'vf_order',
        amount: 12300,
        provider: 'monobank',
        providerId: 'invoice-one',
        status: 'pending',
        providerTime: 0,
        testMode: false,
      }),
    ).toMatchObject({ expiresAt: '2026-11-03T00:00:00.000Z', closedUnpaid: true });
  });

  it('confirms the current LiqPay attempt by signed merchant status request before authorizing an ID change', async () => {
    const signedPayload = {
      public_key: 'synthetic-public',
      action: 'pay',
      amount: 123,
      currency: 'UAH',
      order_id: 'vf_order',
      payment_id: 'attempt-one',
      status: 'failure',
      end_date: 10,
    };
    const data = Buffer.from(JSON.stringify(signedPayload)).toString('base64');
    const signature = createHash('sha3-256')
      .update(`synthetic-private${data}synthetic-private`)
      .digest('base64');
    let current = {
      ...signedPayload,
      payment_id: 'attempt-two',
      status: 'wait_compensation',
      end_date: 11,
    };
    const http: typeof fetch = async (input, init) => {
      expect(String(input)).toBe('https://www.liqpay.ua/api/request');
      expect(init?.method).toBe('POST');
      const fields = new URLSearchParams(String(init?.body));
      const request = JSON.parse(Buffer.from(fields.get('data')!, 'base64').toString());
      expect(request).toMatchObject({
        version: 7,
        public_key: 'synthetic-public',
        action: 'status',
        order_id: 'vf_order',
      });
      expect(request.private_key).toBeUndefined();
      expect(fields.get('signature')).toBe(
        createHash('sha3-256')
          .update(`synthetic-private${fields.get('data')}synthetic-private`)
          .digest('base64'),
      );
      return Response.json(current);
    };
    const gateway = new LiqPayGateway(config, http);
    expect(await gateway.verifyWebhook({ data, signature })).toMatchObject({
      providerId: 'attempt-two',
      status: 'paid',
      providerTime: 11,
      currentAttemptVerified: true,
    });
    current = { ...current, amount: 124 };
    await expect(gateway.verifyWebhook({ data, signature })).rejects.toThrow(
      'merchant order mismatch',
    );
  });

  it('confirms Mono merchant ownership with authenticated status and returns authoritative state', async () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const payload = {
      invoiceId: 'invoice-one',
      reference: 'vf_order',
      amount: 12300,
      ccy: 980,
      status: 'success',
      modifiedDate: '2026-11-02T12:00:00Z',
    };
    const raw = Buffer.from(JSON.stringify(payload));
    const signature = sign('sha256', raw, keys.privateKey).toString('base64');
    let merchantResponse: Record<string, unknown> = { ...payload, status: 'failure' };
    let denied = false;
    const http: typeof fetch = async (input, init) => {
      expect((init?.headers as Record<string, string>)['X-Token']).toBe('synthetic-token');
      if (String(input).endsWith('/pubkey')) {
        return Response.json({ key: Buffer.from(pem).toString('base64') });
      }
      expect(String(input)).toContain('/invoice/status?invoiceId=invoice-one');
      return denied ? new Response('', { status: 403 }) : Response.json(merchantResponse);
    };
    const gateway = new MonobankGateway(config, http);
    expect((await gateway.verifyWebhook({ raw, signature })).status).toBe('failed');
    merchantResponse = { ...payload, reference: 'other-merchant-reference' };
    await expect(gateway.verifyWebhook({ raw, signature })).rejects.toThrow(
      'merchant invoice mismatch',
    );
    denied = true;
    await expect(gateway.verifyWebhook({ raw, signature })).rejects.toThrow('unavailable');
  });

  it('coalesces Mono key fetches and limits forced refresh to one attempt per minute', async () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const raw = Buffer.from('{}');
    const signature = sign('sha256', raw, other.privateKey).toString('base64');
    let now = 0;
    let calls = 0;
    const http: typeof fetch = async () => {
      calls++;
      await Promise.resolve();
      return Response.json({ key: Buffer.from(pem).toString('base64') });
    };
    const gateway = new MonobankGateway(config, http, () => now);
    await Promise.allSettled(
      Array.from({ length: 20 }, () => gateway.verifyWebhook({ raw, signature })),
    );
    expect(calls).toBe(1);
    now = 59999;
    await expect(gateway.verifyWebhook({ raw, signature })).rejects.toThrow('signature');
    expect(calls).toBe(1);
    now = 60000;
    await Promise.allSettled(
      Array.from({ length: 20 }, () => gateway.verifyWebhook({ raw, signature })),
    );
    expect(calls).toBe(2);
    await expect(gateway.verifyWebhook({ raw, signature: '' })).rejects.toThrow('callback');
    expect(calls).toBe(2);
  });

  it('coalesces 100 identical Mono replays but reads changed webhook state afresh', async () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    let payload = {
      invoiceId: 'invoice-one',
      reference: 'vf_order',
      amount: 12300,
      ccy: 980,
      status: 'success',
      modifiedDate: '2026-11-02T12:00:00Z',
    };
    let invoiceReads = 0;
    const http: typeof fetch = async (input) => {
      if (String(input).endsWith('/pubkey')) {
        return Response.json({ key: Buffer.from(pem).toString('base64') });
      }
      invoiceReads++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json(payload);
    };
    const gateway = new MonobankGateway(config, http);
    const callback = () => {
      const raw = Buffer.from(JSON.stringify(payload));
      return { raw, signature: sign('sha256', raw, keys.privateKey).toString('base64') };
    };
    const original = callback();
    const events = await Promise.all(
      Array.from({ length: 100 }, () => gateway.verifyWebhook(original)),
    );
    expect(events.every((event) => event.status === 'paid')).toBe(true);
    expect(invoiceReads).toBe(1);
    payload = { ...payload, status: 'reversed' };
    expect((await gateway.verifyWebhook(callback())).status).toBe('reversed');
    expect(invoiceReads).toBe(2);
  });

  it('keeps banks unavailable without HTTPS URLs and does not make live calls', () => {
    const invalid = readPaymentConfig({
      ...process.env,
      MONOBANK_TOKEN: 'x',
      PAYMENT_PUBLIC_API_URL: 'http://localhost',
      PAYMENT_RETURN_URL: 'https://example.test',
    });
    expect(new MonobankGateway(invalid).available).toBe(false);
    expect(new LiqPayGateway(readPaymentConfig({})).available).toBe(false);
  });

  it('allows a fixed return-page query while rejecting API-base queries, credentials and fragments', () => {
    const env = {
      MONOBANK_TOKEN: 'synthetic',
      PAYMENT_PUBLIC_API_URL: 'https://api.example.test/api',
      PAYMENT_RETURN_URL: 'https://shop.example.test/?payment=return',
    };
    expect(new MonobankGateway(readPaymentConfig(env)).available).toBe(true);
    expect(
      readPaymentConfig({ ...env, PAYMENT_PUBLIC_API_URL: 'https://api.example.test/api?bad=1' })
        .secureUrls,
    ).toBe(false);
    expect(
      readPaymentConfig({ ...env, PAYMENT_RETURN_URL: 'https://user:pass@shop.example.test/' })
        .secureUrls,
    ).toBe(false);
    expect(
      readPaymentConfig({ ...env, PAYMENT_RETURN_URL: 'https://shop.example.test/#payment' })
        .secureUrls,
    ).toBe(false);
  });
});
