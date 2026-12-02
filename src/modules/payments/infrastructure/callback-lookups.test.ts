import { describe, expect, it } from 'vitest';
import { CallbackLookups } from './callback-lookups';

describe('independent bounded callback lookups', () => {
  it('coalesces only identical in-flight events and never caches completed state', async () => {
    const lookups = new CallbackLookups();
    let calls = 0;
    const poll = async () => {
      calls++;
      await Promise.resolve();
      return calls;
    };
    expect(
      await Promise.all(Array.from({ length: 100 }, () => lookups.run('event-one', poll))),
    ).toEqual(Array(100).fill(1));
    expect(calls).toBe(1);
    await lookups.run('event-one', poll);
    await lookups.run('event-two', poll);
    expect(calls).toBe(3);
  });

  it('rejects excess distinct in-flight events with retryable unavailability', async () => {
    const lookups = new CallbackLookups();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const active = Array.from({ length: 8 }, (_, index) =>
      lookups.run(String(index), async () => {
        await blocked;
        return index;
      }),
    );
    await expect(lookups.run('overflow', async () => 9)).rejects.toMatchObject({
      code: 'unavailable',
    });
    release();
    await Promise.all(active);
    expect(await lookups.run('overflow', async () => 9)).toBe(9);
  });
});
