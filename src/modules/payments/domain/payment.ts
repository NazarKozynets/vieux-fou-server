export type PaymentProvider = 'monobank' | 'liqpay' | 'cod';
export type PaymentStatus =
  | 'creating'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'reversed'
  | 'reconciliation_required'
  | 'cod_due';

export interface Checkout {
  kind: 'redirect' | 'form';
  url: string;
  fields?: { data: string; signature: string };
}

export interface PaymentSession {
  status: PaymentStatus;
  provider: PaymentProvider;
  checkout?: Checkout;
  expiresAt?: string;
}

export interface PaymentRecord extends PaymentSession {
  orderId: string;
  reference: string;
  amount: number;
  providerId?: string;
  providerTime: number;
  testMode: boolean;
  createdAt?: number;
  closedUnpaid?: boolean;
  cancelled?: boolean;
}

export interface PaymentEvent {
  provider: Exclude<PaymentProvider, 'cod'>;
  reference: string;
  providerId: string;
  amount: number;
  currency: 'UAH';
  status: Exclude<PaymentStatus, 'creating' | 'cod_due'>;
  providerTime: number;
  currentAttemptVerified?: true;
  closedUnpaid?: true;
  expiresAt?: string;
}

export function toMinorUnits(total: number): number {
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(total * 100)) {
    throw new Error('Saved order has an invalid payment total');
  }
  return total * 100;
}

export function nextStatus(current: PaymentRecord, event: PaymentEvent): PaymentStatus {
  if (current.status === 'reversed') {
    return current.status;
  }
  if (event.providerTime < current.providerTime) {
    return current.status;
  }
  if (current.status === 'paid' && event.status !== 'reversed') {
    return current.status;
  }
  const newLiqPayAttempt =
    current.provider === 'liqpay' &&
    current.providerId !== event.providerId &&
    event.currentAttemptVerified === true &&
    event.providerTime > current.providerTime;
  if (
    (current.status === 'failed' || current.status === 'expired') &&
    event.status === 'pending' &&
    !newLiqPayAttempt
  ) {
    return current.status;
  }
  if (current.testMode && event.status === 'paid') {
    return 'reconciliation_required';
  }
  return event.status;
}
