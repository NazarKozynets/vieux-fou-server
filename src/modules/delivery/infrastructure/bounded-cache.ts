import { unavailable } from './provider-error';

interface Entry<T> {
  expiresAt: number;
  value?: T;
  error?: unknown;
}

export class BoundedCache<T> {
  private readonly values = new Map<string, Entry<T>>();
  private readonly pending = new Map<string, Promise<T>>();

  constructor(
    private readonly capacity = 128,
    private readonly maxPending = 16,
    private readonly now: () => number = Date.now,
  ) {}

  async get(key: string, load: () => Promise<T>, ttlMs = 60_000): Promise<T> {
    const cached = this.values.get(key);
    if (cached && cached.expiresAt > this.now()) {
      if (cached.error) {
        throw cached.error;
      }
      return cached.value as T;
    }
    this.values.delete(key);

    const existing = this.pending.get(key);
    if (existing) {
      return existing;
    }
    if (this.pending.size >= this.maxPending) {
      throw unavailable();
    }

    // Register before awaiting so simultaneous readers share the same provider request.
    const result = Promise.resolve().then(load);
    this.pending.set(key, result);
    try {
      const value = await result;
      if (ttlMs > 0) {
        this.save(key, { value, expiresAt: this.now() + ttlMs });
      }
      return value;
    } catch (error) {
      // A short failure cooldown prevents repeated keys hammering an unavailable carrier.
      this.save(key, { error, expiresAt: this.now() + 2_000 });
      throw error;
    } finally {
      this.pending.delete(key);
    }
  }

  private save(key: string, value: Entry<T>): void {
    this.values.delete(key);
    if (this.values.size >= this.capacity) {
      const oldest = this.values.keys().next().value;
      if (oldest !== undefined) {
        this.values.delete(oldest);
      }
    }
    this.values.set(key, value);
  }
}
