import type { CartItem, Customer, OrderReceipt } from '../../orders/domain/order';
import type { PaymentStatus } from '../../payments/domain/payment';
import type { Fulfillment, FulfillmentStatus } from '../domain/fulfillment';

export const ADMIN_ORDERS_STORE = Symbol('AdminOrdersStore');

export interface AdminOrderSummary {
  id: string;
  number: string;
  customerName: string;
  createdAt: string;
  total: number;
  currency: 'UAH';
  fulfillmentStatus: FulfillmentStatus;
  paymentStatus: PaymentStatus | 'none';
  paymentTestMode: boolean;
  trackingNumber: string | null;
}

export interface AdminOrderDetail extends AdminOrderSummary {
  receipt: OrderReceipt;
  customer: Customer;
  returns?: OrderReturn[];
}

export interface OrderReturn extends Pick<CartItem, 'productId' | 'size'> {
  received: number;
  sellable: number;
}

export interface ReceiveOrderReturn {
  requestId: string;
  items: (CartItem & { sellable: boolean })[];
}

export interface AdminOrderListQuery {
  q?: string;
  status?: FulfillmentStatus;
  payment?: 'paid' | 'unpaid';
  page: number;
  pageSize: number;
}

export interface AdminOrderPage {
  items: AdminOrderSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminOverview {
  orderCount: number;
  paidOrderCount: number;
  paidTotal: number;
  toShipCount: number;
  currency: 'UAH';
}

export interface AdminOrdersStore {
  list(query: AdminOrderListQuery): Promise<AdminOrderPage>;
  get(id: string): Promise<AdminOrderDetail>;
  update(id: string, patch: Partial<Fulfillment>): Promise<AdminOrderDetail>;
  receiveReturn(id: string, request: ReceiveOrderReturn): Promise<AdminOrderDetail>;
  overview(): Promise<AdminOverview>;
}
