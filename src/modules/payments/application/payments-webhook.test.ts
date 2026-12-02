import { describe, expect, it } from 'vitest';
import { Payments } from './payments';
import type { PaymentGateway, PaymentRepository } from './payment-ports';
import type { PaymentEvent } from '../domain/payment';

const event: PaymentEvent = {
  provider: 'monobank',
  reference: 'vf_order',
  providerId: 'invoice-one',
  amount: 12300,
  currency: 'UAH',
  status: 'paid',
  providerTime: 1,
};

function fixture() {
  let commits = 0;
  let verifies = 0;
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gateway: PaymentGateway = {
    provider: 'monobank',
    available: true,
    create: async () => {
      throw new Error('Unused');
    },
    status: async () => undefined,
    verifyWebhook: async () => {
      verifies++;
      return event;
    },
  };
  const repository: PaymentRepository = {
    find: async () => undefined,
    reserve: async () => {
      throw new Error('Unused');
    },
    attach: async () => {
      throw new Error('Unused');
    },
    markUncertain: async () => {
      throw new Error('Unused');
    },
    reconcile: async () => {
      await blocked;
      commits++;
    },
  };
  const payments = new Payments(
    { findByRequest: async () => undefined },
    repository,
    [gateway],
    false,
  );
  return { payments, release, counts: () => ({ commits, verifies }) };
}

describe('complete webhook admission and deduplication', () => {
  it('coalesces duplicates through commit and reads afresh after completion', async () => {
    const context = fixture();
    const input = { signature: 'synthetic', raw: new Uint8Array([1, 2, 3]) };
    const requests = Array.from({ length: 100 }, () => context.payments.webhook('monobank', input));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(context.counts()).toEqual({ verifies: 1, commits: 0 });
    context.release();
    await Promise.all(requests);
    expect(context.counts()).toEqual({ verifies: 1, commits: 1 });
    await context.payments.webhook('monobank', input);
    expect(context.counts()).toEqual({ verifies: 2, commits: 2 });
  });

  it('bounds distinct complete pipelines and releases slots after commit', async () => {
    const context = fixture();
    const active = Array.from({ length: 8 }, (_, index) =>
      context.payments.webhook('monobank', {
        signature: String(index),
        raw: new Uint8Array([index]),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    await expect(
      context.payments.webhook('monobank', { signature: 'overflow' }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(context.counts()).toEqual({ verifies: 8, commits: 0 });
    context.release();
    await Promise.all(active);
    await context.payments.webhook('monobank', { signature: 'overflow' });
    expect(context.counts()).toEqual({ verifies: 9, commits: 9 });
  });
});
