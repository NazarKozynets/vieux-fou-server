import type { Checkout, PaymentEvent, PaymentProvider, PaymentRecord } from '../domain/payment';

export interface PaymentRepository {
  find(orderId: string): Promise<PaymentRecord | undefined>;
  reserve(record: PaymentRecord): Promise<{ acquired: boolean; record: PaymentRecord }>;
  attach(
    orderId: string,
    providerId: string | undefined,
    checkout: Checkout,
    expiresAt?: string,
  ): Promise<PaymentRecord>;
  markUncertain(orderId: string, providerId?: string): Promise<PaymentRecord>;
  reconcile(event: PaymentEvent): Promise<void>;
}

export interface PaymentGateway {
  readonly provider: Exclude<PaymentProvider, 'cod'>;
  readonly available: boolean;
  create(input: {
    reference: string;
    amount: number;
  }): Promise<{ providerId?: string; checkout: Checkout; expiresAt?: string }>;
  status(record: PaymentRecord): Promise<PaymentEvent | undefined>;
  verifyWebhook(input: {
    raw?: Uint8Array;
    signature: string;
    data?: string;
  }): Promise<PaymentEvent>;
}
