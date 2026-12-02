import type { PaymentEvent } from '../domain/payment';

export class StatusPoller {
  private readonly entries = new Map<
    string,
    { until: number; promise: Promise<PaymentEvent | undefined> }
  >();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly capacity = 512,
  ) {}

  async run(
    key: string,
    poll: () => Promise<PaymentEvent | undefined>,
  ): Promise<PaymentEvent | undefined> {
    const now = this.now();
    const existing = this.entries.get(key);
    if (existing && existing.until > now) {
      return existing.promise;
    }
    for (const [entryKey, entry] of this.entries) {
      if (entry.until <= now) {
        this.entries.delete(entryKey);
      }
    }
    if (this.entries.size >= this.capacity) {
      return undefined;
    }
    const entry = {
      until: Infinity,
      promise: Promise.resolve(undefined) as Promise<PaymentEvent | undefined>,
    };
    entry.promise = Promise.resolve()
      .then(poll)
      .finally(() => {
        entry.until = this.now() + 2000;
      });
    this.entries.set(key, entry);
    return entry.promise;
  }
}
