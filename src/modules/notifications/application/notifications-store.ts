export const NOTIFICATIONS_STORE = Symbol('NotificationsStore');

export const notificationKinds = [
  'order.created',
  'payment.paid',
  'payment.review',
  'order.cancelled',
  'order.returned',
  'stock.sold_out',
  'stock.shortage',
] as const;

type NotificationKind = (typeof notificationKinds)[number];

export interface NotificationQuery {
  q?: string;
  kind?: NotificationKind;
  read?: 'unread' | 'read';
  sort?: 'newest' | 'oldest';
  page: number;
  pageSize: number;
}

export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  orderId?: string;
  productId?: string;
}

export interface NotificationPage {
  items: Notification[];
  total: number;
  page: number;
  pageSize: number;
  unreadCount: number;
}

export interface NotificationsStore {
  list(query: NotificationQuery): Promise<NotificationPage>;
  markRead(id: string): Promise<void>;
}
