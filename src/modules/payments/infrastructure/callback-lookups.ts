import { BusinessError } from '../../../shared/domain/business-error';

export class CallbackLookups {
  private readonly active = new Map<string, Promise<unknown>>();

  async run<T>(key: string, lookup: () => Promise<T>): Promise<T> {
    const existing = this.active.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
    if (this.active.size >= 8) {
      throw new BusinessError('unavailable', 'Payment callback capacity temporarily exhausted');
    }
    const result = Promise.resolve()
      .then(lookup)
      .finally(() => {
        this.active.delete(key);
      });
    this.active.set(key, result);
    return result;
  }
}
