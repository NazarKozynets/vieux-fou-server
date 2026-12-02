import { describe, expect, it } from 'vitest';
import { StatusPoller } from './status-poller';
import type { PaymentEvent } from '../domain/payment';

describe('bounded provider status polling', () => {
  it('coalesces parallel reads and keeps a minimum cooldown after completion', async () => {
    let now = 0;
    let calls = 0;
    const poller = new StatusPoller(() => now, 2);
    const poll = async () => {
      calls++;
      return undefined;
    };
    await Promise.all(Array.from({ length: 20 }, () => poller.run('one', poll)));
    expect(calls).toBe(1);
    now = 1999;
    await poller.run('one', poll);
    expect(calls).toBe(1);
    now = 2000;
    await poller.run('one', poll);
    expect(calls).toBe(2);
  });

  it('bounds tracked keys and cools down failures too', async () => {
    let now = 0;
    let calls = 0;
    const poller = new StatusPoller(() => now, 1);
    const failure = async (): Promise<PaymentEvent | undefined> => {
      calls++;
      throw new Error('synthetic');
    };
    await expect(poller.run('one', failure)).rejects.toThrow('synthetic');
    await expect(poller.run('one', failure)).rejects.toThrow('synthetic');
    expect(await poller.run('two', failure)).toBeUndefined();
    expect(calls).toBe(1);
    now = 2000;
    await expect(poller.run('two', failure)).rejects.toThrow('synthetic');
    expect(calls).toBe(2);
  });
});
