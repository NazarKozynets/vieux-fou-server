import type { PaymentProvider } from '../domain/payment';

export interface PayableOrder {
  id: string;
  requestId: string;
  total: number;
  currency: 'UAH';
  paymentMethod: PaymentProvider;
  country: 'UA';
}

export interface PayableOrderReader {
  findByRequest(requestId: string): Promise<PayableOrder | undefined>;
}
