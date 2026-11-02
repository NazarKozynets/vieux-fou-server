import { createHash, randomUUID } from 'node:crypto';
import type { OrderIdentity } from '../application/order-identity';

export class CryptoOrderIdentity implements OrderIdentity {
  fingerprint(input: string) {
    return createHash('sha256').update(input).digest('hex');
  }

  nextId() {
    return randomUUID();
  }
}
