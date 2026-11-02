import type { Size } from '../../catalog/domain/product';

export interface CartItem {
  productId: string;
  size: Size;
  quantity: number;
}
export interface Customer {
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
}
export interface CreateOrderInput {
  customer: Customer;
  items: CartItem[];
  requestId: string;
}
export interface OrderLine extends CartItem {
  name: string;
  unitPrice: number;
}
export interface OrderReceipt {
  id: string;
  number: string;
  subtotal: number;
  shipping: number;
  total: number;
  currency: 'UAH';
  status: 'demo';
  items: OrderLine[];
  createdAt: string;
}
export interface StoredOrder {
  requestId: string;
  fingerprint: string;
  receipt: OrderReceipt;
  customer: Customer;
}
