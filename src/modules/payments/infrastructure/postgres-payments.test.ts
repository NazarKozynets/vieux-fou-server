import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../scripts/lib/test-database.mjs';
import { openDatabase } from '../../../infrastructure/database/database';
import { PostgresInventory } from '../../inventory/infrastructure/postgres-inventory';
import { Payments } from '../application/payments';
import type { PayableOrder } from '../application/payable-order-reader';
import type { PaymentGateway } from '../application/payment-ports';
import type { PaymentEvent } from '../domain/payment';
import { PostgresPaymentsRepository } from './postgres-payments.repository';
import { MonobankGateway } from './providers';
import { readPaymentConfig } from './payment-config';

async function fixture() {
  const target = await testDatabase();
  const database = await openDatabase({ url: target.url, poolSize: 6 });
  const order: PayableOrder = {
    id: randomUUID(),
    requestId: randomUUID(),
    total: 123,
    currency: 'UAH',
    paymentMethod: 'monobank',
    country: 'UA',
  };
  await database.pool.query('INSERT INTO catalog (id, slug, payload) VALUES ($1, $1, $2)', [
    'fixture-tee',
    { sizes: ['M'] },
  ]);
  await new PostgresInventory(database.pool).setPhysical('fixture-tee', 'M', {
    physical: 1,
    expectedVersion: 0,
  });
  await database.pool.query(
    'INSERT INTO orders (id, request_id, fingerprint, receipt, customer, created_at) VALUES ($1, $2, $3, $4, $5, now())',
    [
      order.id,
      order.requestId,
      'synthetic',
      { items: [{ productId: 'fixture-tee', size: 'M', quantity: 1 }] },
      '{}',
    ],
  );
  const repository = new PostgresPaymentsRepository(database.pool);
  const event: PaymentEvent = {
    provider: 'monobank',
    reference: `vf_${order.id}`,
    providerId: 'invoice-one',
    amount: 12300,
    currency: 'UAH',
    status: 'paid',
    providerTime: 10,
  };
  return {
    database,
    order,
    repository,
    event,
    close: async () => {
      await database.close();
      await target.close();
    },
  };
}

function gateway(create: PaymentGateway['create']): PaymentGateway {
  return {
    provider: 'monobank',
    available: true,
    create,
    status: async () => undefined,
    verifyWebhook: async () => {
      throw new Error('Unused in persistence tests');
    },
  };
}

describe('real PostgreSQL payment creation and reconciliation', () => {
  it('coalesces the complete signed Mono pipeline through PostgreSQL commit and refreshes after completion', async () => {
    const context = await fixture();
    try {
      class CountingRepository extends PostgresPaymentsRepository {
        calls = 0;
        active = 0;
        maximum = 0;

        async reconcile(event: PaymentEvent): Promise<void> {
          this.calls++;
          this.active++;
          this.maximum = Math.max(this.maximum, this.active);
          try {
            await new Promise((resolve) => setTimeout(resolve, 5));
            await super.reconcile(event);
          } finally {
            this.active--;
          }
        }
      }
      const repository = new CountingRepository(context.database.pool);
      const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      let state = {
        invoiceId: 'invoice-one',
        reference: context.event.reference,
        amount: 12300,
        ccy: 980,
        status: 'success',
        modifiedDate: '2026-11-02T12:00:00Z',
      };
      let bankReads = 0;
      const http: typeof fetch = async (input) => {
        if (String(input).endsWith('/create')) {
          return Response.json({
            invoiceId: 'invoice-one',
            pageUrl: 'https://pay.mbnk.biz/invoice-one',
          });
        }
        if (String(input).endsWith('/pubkey')) {
          return Response.json({ key: Buffer.from(pem).toString('base64') });
        }
        bankReads++;
        return Response.json(state);
      };
      const config = readPaymentConfig({
        MONOBANK_TOKEN: 'synthetic',
        PAYMENT_PUBLIC_API_URL: 'https://api.example.test/api',
        PAYMENT_RETURN_URL: 'https://shop.example.test/?payment=return',
      });
      const payments = new Payments(
        { findByRequest: async () => context.order },
        repository,
        [new MonobankGateway(config, http)],
        false,
      );
      await payments.session(context.order.requestId);
      const raw = Buffer.from(JSON.stringify(state));
      const callback = { raw, signature: sign('sha256', raw, keys.privateKey).toString('base64') };
      await Promise.all(Array.from({ length: 100 }, () => payments.webhook('monobank', callback)));
      expect({
        bankReads,
        reconciliations: repository.calls,
        maxConcurrentReconcile: repository.maximum,
      }).toEqual({ bankReads: 1, reconciliations: 1, maxConcurrentReconcile: 1 });
      expect((await repository.find(context.order.id))?.status).toBe('paid');
      state = { ...state, status: 'reversed', modifiedDate: '2026-11-02T12:00:01Z' };
      await payments.webhook('monobank', callback);
      expect({ bankReads, reconciliations: repository.calls }).toEqual({
        bankReads: 2,
        reconciliations: 2,
      });
      expect((await repository.find(context.order.id))?.status).toBe('reversed');
    } finally {
      await context.close();
    }
  });
  it('accepts only a newer merchant-confirmed LiqPay attempt while unpaid and never switches paid invoices', async () => {
    const context = await fixture();
    try {
      await context.repository.reserve({
        orderId: context.order.id,
        reference: context.event.reference,
        amount: 12300,
        provider: 'liqpay',
        status: 'pending',
        testMode: false,
        providerTime: 0,
      });
      const first = {
        ...context.event,
        provider: 'liqpay' as const,
        providerId: 'attempt-one',
        status: 'failed' as const,
        providerTime: 10,
      };
      await context.repository.reconcile(first);
      const second = {
        ...first,
        providerId: 'attempt-two',
        providerTime: 11,
        status: 'pending' as const,
      };
      await expect(context.repository.reconcile(second)).rejects.toThrow('match');
      await expect(
        context.repository.reconcile({ ...second, currentAttemptVerified: true, providerTime: 9 }),
      ).rejects.toThrow('match');
      await context.repository.reconcile({ ...second, currentAttemptVerified: true });
      expect((await context.repository.find(context.order.id))?.providerId).toBe('attempt-two');
      expect((await context.repository.find(context.order.id))?.status).toBe('pending');
      await context.repository.reconcile({
        ...second,
        status: 'paid',
        providerTime: 12,
        currentAttemptVerified: true,
      });
      await expect(
        context.repository.reconcile({
          ...second,
          providerId: 'attempt-three',
          providerTime: 13,
          currentAttemptVerified: true,
        }),
      ).rejects.toThrow('match');
      expect((await context.repository.find(context.order.id))?.status).toBe('paid');
    } finally {
      await context.close();
    }
  });
  it('reuses the same failed checkout and reconciles expired sessions without creating invoices', async () => {
    const context = await fixture();
    try {
      let creates = 0;
      const current: { event?: PaymentEvent } = {};
      const checkout = { kind: 'redirect' as const, url: 'https://pay.mbnk.biz/invoice-one' };
      const bank = {
        ...gateway(async () => {
          creates++;
          return { providerId: 'invoice-one', checkout };
        }),
        status: async () => current.event,
      };
      const useCase = new Payments(
        { findByRequest: async () => context.order },
        context.repository,
        [bank],
        false,
      );
      await useCase.session(context.order.requestId);
      await context.repository.reconcile({ ...context.event, status: 'failed', providerTime: 1 });
      expect(await useCase.session(context.order.requestId)).toEqual({
        provider: 'monobank',
        status: 'failed',
        checkout,
      });
      await context.repository.reconcile({ ...context.event, status: 'expired', providerTime: 2 });
      expect(await useCase.session(context.order.requestId)).toEqual({
        provider: 'monobank',
        status: 'expired',
      });
      current.event = { ...context.event, providerTime: 3 };
      expect(await useCase.session(context.order.requestId)).toEqual({
        provider: 'monobank',
        status: 'paid',
      });
      expect(creates).toBe(1);
    } finally {
      await context.close();
    }
  });
  it('reserves one invoice across concurrent calls, persists the winner and omits the private capability', async () => {
    const context = await fixture();
    try {
      let creates = 0;
      const bank = gateway(async ({ amount }) => {
        creates++;
        expect(amount).toBe(12300);
        await new Promise((resolve) => setTimeout(resolve, 30));
        return {
          providerId: 'invoice-one',
          checkout: { kind: 'redirect', url: 'https://pay.mbnk.biz/invoice-one' },
        };
      });
      const useCase = new Payments(
        { findByRequest: async () => context.order },
        context.repository,
        [bank],
        false,
      );
      const responses = await Promise.all(
        Array.from({ length: 12 }, () => useCase.session(context.order.requestId)),
      );
      expect(creates).toBe(1);
      expect(responses.some((response) => response.status === 'pending')).toBe(true);
      expect(JSON.stringify(responses)).not.toContain(context.order.requestId);
      const restarted = new Payments(
        { findByRequest: async () => context.order },
        new PostgresPaymentsRepository(context.database.pool),
        [bank],
        false,
      );
      expect((await restarted.session(context.order.requestId)).status).toBe('pending');
      expect(creates).toBe(1);
    } finally {
      await context.close();
    }
  });

  it('does not retry ambiguous create and recovers a late callback by reserved reference', async () => {
    const context = await fixture();
    try {
      let creates = 0;
      const useCase = new Payments(
        { findByRequest: async () => context.order },
        context.repository,
        [
          gateway(async () => {
            creates++;
            throw new Error('Request timed out after provider accepted it');
          }),
        ],
        false,
      );
      expect((await useCase.session(context.order.requestId)).status).toBe(
        'reconciliation_required',
      );
      expect((await useCase.session(context.order.requestId)).status).toBe(
        'reconciliation_required',
      );
      expect(creates).toBe(1);
      await context.repository.reconcile(context.event);
      expect((await useCase.status(context.order.requestId)).status).toBe('paid');
      expect((await context.repository.find(context.order.id))?.providerId).toBe('invoice-one');
    } finally {
      await context.close();
    }
  });

  it('keeps the known invoice ID for status recovery when both local attach attempts fail', async () => {
    const context = await fixture();
    try {
      let attaches = 0;
      let creates = 0;
      class FailingAttach extends PostgresPaymentsRepository {
        override async attach(): Promise<never> {
          attaches++;
          throw new Error('Synthetic persistence failure');
        }
      }
      const bank = {
        ...gateway(async () => {
          creates++;
          return {
            providerId: context.event.providerId,
            checkout: { kind: 'redirect', url: 'https://pay.mbnk.biz/invoice-one' },
          };
        }),
        status: async (record: Parameters<PaymentGateway['status']>[0]) => {
          expect(record.providerId).toBe(context.event.providerId);
          return context.event;
        },
      };
      const payments = new Payments(
        { findByRequest: async () => context.order },
        new FailingAttach(context.database.pool),
        [bank],
        false,
      );
      expect((await payments.session(context.order.requestId)).status).toBe(
        'reconciliation_required',
      );
      expect((await payments.status(context.order.requestId)).status).toBe('paid');
      expect({ creates, attaches }).toEqual({ creates: 1, attaches: 2 });
    } finally {
      await context.close();
    }
  });

  it('rolls back wrong amount/invoice and reconciles repeated/out-of-order events monotonically', async () => {
    const context = await fixture();
    try {
      await context.repository.reserve({
        orderId: context.order.id,
        reference: context.event.reference,
        amount: 12300,
        provider: 'monobank',
        status: 'creating',
        testMode: false,
        providerTime: 0,
      });
      await expect(context.repository.reconcile({ ...context.event, amount: 1 })).rejects.toThrow(
        'match',
      );
      expect((await context.repository.find(context.order.id))?.status).toBe('creating');
      await context.repository.reconcile(context.event);
      await expect(
        context.repository.reconcile({ ...context.event, providerId: 'another-invoice' }),
      ).rejects.toThrow('match');
      await Promise.all([
        context.repository.reconcile(context.event),
        context.repository.reconcile({ ...context.event, providerTime: 5, status: 'failed' }),
        context.repository.reconcile({ ...context.event, providerTime: 11, status: 'pending' }),
      ]);
      expect((await context.repository.find(context.order.id))?.status).toBe('paid');
      await context.repository.reconcile({
        ...context.event,
        providerTime: 12,
        status: 'reversed',
      });
      await context.repository.reconcile({ ...context.event, providerTime: 13 });
      expect((await context.repository.find(context.order.id))?.status).toBe('reversed');
      const stored = await context.database.pool.query('SELECT * FROM checkout_payments');
      expect(JSON.stringify(stored.rows)).not.toContain('card');
    } finally {
      await context.close();
    }
  });

  it('keeps COD due, test payments unpaid, and rejects legacy/no-method orders', async () => {
    const context = await fixture();
    try {
      const codOrder = { ...context.order, paymentMethod: 'cod' as const };
      const cod = new Payments(
        { findByRequest: async () => codOrder },
        context.repository,
        [],
        true,
      );
      expect(await cod.session(codOrder.requestId)).toEqual({ provider: 'cod', status: 'cod_due' });
      expect((await context.repository.find(codOrder.id))?.testMode).toBe(false);
      await expect(context.repository.reconcile(context.event)).rejects.toThrow('match');
      const legacy = new Payments(
        {
          findByRequest: async () =>
            ({ ...context.order, paymentMethod: undefined }) as unknown as PayableOrder,
        },
        context.repository,
        [],
        false,
      );
      await expect(legacy.session(context.order.requestId)).rejects.toThrow('eligible');
    } finally {
      await context.close();
    }
    const test = await fixture();
    try {
      await test.repository.reserve({
        orderId: test.order.id,
        reference: test.event.reference,
        amount: 12300,
        provider: 'monobank',
        status: 'creating',
        testMode: true,
        providerTime: 0,
      });
      await test.repository.reconcile(test.event);
      expect((await test.repository.find(test.order.id))?.status).toBe('reconciliation_required');
    } finally {
      await test.close();
    }
  });

  it('rolls back a real database failure without changing settled payment truth', async () => {
    const context = await fixture();
    try {
      await context.repository.reserve({
        orderId: context.order.id,
        reference: context.event.reference,
        amount: 12300,
        provider: 'monobank',
        status: 'creating',
        testMode: false,
        providerTime: 0,
      });
      await context.repository.reconcile(context.event);
      await context.database.pool.query(
        "CREATE FUNCTION reject_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic persistence failure'; END $$",
      );
      await context.database.pool.query(
        'CREATE TRIGGER reject_payment_update BEFORE UPDATE ON checkout_payments FOR EACH ROW EXECUTE FUNCTION reject_payment_update()',
      );
      await expect(
        context.repository.reconcile({ ...context.event, status: 'reversed', providerTime: 12 }),
      ).rejects.toThrow('synthetic persistence failure');
      expect((await context.repository.find(context.order.id))?.status).toBe('paid');
    } finally {
      await context.close();
    }
  });
});
