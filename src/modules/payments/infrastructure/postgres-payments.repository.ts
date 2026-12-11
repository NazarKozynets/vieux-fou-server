import type { Pool, PoolClient } from 'pg';
import { recordChange } from '../../../infrastructure/database/record-change';
import { BusinessError } from '../../../shared/domain/business-error';
import { inventoryTransaction } from '../../inventory/infrastructure/inventory-transaction';
import { finishReservation, reserveStock } from '../../inventory/infrastructure/postgres-inventory';
import type { OrderReceipt } from '../../orders/domain/order';
import type { PaymentRepository } from '../application/payment-ports';
import {
  nextStatus,
  type Checkout,
  type PaymentEvent,
  type PaymentRecord,
} from '../domain/payment';

interface PaymentRow {
  order_id: string;
  reference: string;
  provider: PaymentRecord['provider'];
  amount: string;
  status: PaymentRecord['status'];
  provider_id: string | null;
  checkout: Checkout | null;
  provider_time: string;
  test_mode: boolean;
  created_at: Date;
  closed_unpaid: boolean;
  expires_at: Date | null;
  cancelled?: boolean;
}

function map(row: PaymentRow): PaymentRecord {
  return {
    orderId: row.order_id,
    reference: row.reference,
    provider: row.provider,
    amount: Number(row.amount),
    status: row.status,
    providerId: row.provider_id ?? undefined,
    checkout: row.checkout ?? undefined,
    providerTime: Number(row.provider_time),
    testMode: row.test_mode,
    createdAt: row.created_at.getTime(),
    closedUnpaid: row.closed_unpaid,
    expiresAt: row.expires_at?.toISOString(),
    cancelled: row.cancelled,
  };
}

const cancelledOrder = `EXISTS (SELECT 1 FROM admin_order_fulfillment AS f
  WHERE f.order_id = p.order_id AND f.status = 'cancelled') AS cancelled`;

async function notifyPayment(
  client: PoolClient,
  orderId: string,
  kind: 'payment.paid' | 'payment.review',
) {
  await recordChange(client, {
    type: 'orders.changed',
    notification: {
      key: `${kind}:${orderId}`,
      kind,
      title: kind === 'payment.paid' ? 'Оплату підтверджено' : 'Потрібна перевірка оплати',
      message: `VF-${orderId.slice(0, 8).toUpperCase()}`,
      orderId,
    },
  });
}

export class PostgresPaymentsRepository implements PaymentRepository {
  constructor(private readonly pool: Pool) {}

  async find(
    orderId: string,
    connection: Pool | PoolClient = this.pool,
  ): Promise<PaymentRecord | undefined> {
    const { rows } = await connection.query<PaymentRow>(
      `SELECT p.*, ${cancelledOrder} FROM checkout_payments AS p WHERE order_id = $1`,
      [orderId],
    );
    return rows[0] && map(rows[0]);
  }

  async reserve(record: PaymentRecord): Promise<{ acquired: boolean; record: PaymentRecord }> {
    return inventoryTransaction(this.pool, async (client) => {
      // Cancellation, shipment and reconciliation serialize on the same order row.
      const {
        rows: [order],
      } = await client.query<{ receipt: OrderReceipt }>(
        'SELECT receipt FROM orders WHERE id = $1 FOR UPDATE',
        [record.orderId],
      );
      if (!order) {
        throw new BusinessError('not_found', 'Payable order not found');
      }
      const winner = await this.find(record.orderId, client);
      if (winner) {
        if (
          winner.amount !== record.amount ||
          winner.provider !== record.provider ||
          winner.reference !== record.reference
        ) {
          throw new BusinessError('conflict', 'Payment reservation mismatch');
        }
        return { acquired: false, record: winner };
      }

      const fulfillment = await client.query<{ status: string }>(
        'SELECT status FROM admin_order_fulfillment WHERE order_id = $1',
        [record.orderId],
      );
      if (!['new', 'processing', 'ready'].includes(fulfillment.rows[0]?.status ?? 'new')) {
        throw new BusinessError('conflict', 'Замовлення більше не приймає оплату');
      }
      if (!Array.isArray(order.receipt.items) || !order.receipt.items.length) {
        throw new BusinessError('conflict', 'Не вдалося визначити позиції замовлення');
      }
      if (!record.testMode || record.provider === 'cod') {
        await reserveStock(client, record.orderId, order.receipt.items);
      }
      const result = await client.query<PaymentRow>(
        `INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          record.orderId,
          record.reference,
          record.provider,
          record.amount,
          record.status,
          record.testMode,
        ],
      );
      await recordChange(client, { type: 'orders.changed' });
      return { acquired: true, record: map(result.rows[0]) };
    });
  }

  async attach(
    orderId: string,
    providerId: string | undefined,
    checkout: Checkout,
    expiresAt?: string,
  ): Promise<PaymentRecord> {
    return inventoryTransaction(this.pool, async (client) => {
      // A fast webhook may have already settled the invoice before create responds.
      const { rows } = await client.query<PaymentRow>(
        `UPDATE checkout_payments AS p SET provider_id = COALESCE(provider_id, $2), checkout = $3::jsonb,
           expires_at = COALESCE(expires_at, $4),
           status = CASE WHEN status = 'creating' OR (status = 'reconciliation_required'
             AND provider_id IS NULL AND NOT closed_unpaid) THEN 'pending' ELSE status END, updated_at = now()
         WHERE order_id = $1 AND (provider_id IS NULL OR provider_id = $2 OR $2 IS NULL)
         RETURNING p.*, ${cancelledOrder}`,
        [orderId, providerId ?? null, JSON.stringify(checkout), expiresAt ?? null],
      );
      if (!rows[0]) {
        throw new Error('Payment invoice mismatch');
      }
      await recordChange(client, { type: 'orders.changed' });
      return map(rows[0]);
    });
  }

  async markUncertain(orderId: string, providerId?: string): Promise<PaymentRecord> {
    return inventoryTransaction(this.pool, async (client) => {
      const { rows } = await client.query<PaymentRow>(
        `UPDATE checkout_payments AS p SET status = 'reconciliation_required',
           provider_id = COALESCE(provider_id, $2), updated_at = now()
         WHERE order_id = $1 AND status = 'creating' RETURNING p.*, ${cancelledOrder}`,
        [orderId, providerId ?? null],
      );
      if (rows[0]) {
        await notifyPayment(client, orderId, 'payment.review');
        return map(rows[0]);
      }
      const current = await this.find(orderId, client);
      if (!current) {
        throw new Error('Payment reservation missing');
      }
      return current;
    });
  }

  async reconcile(event: PaymentEvent): Promise<void> {
    await inventoryTransaction(this.pool, async (client) => {
      await client.query(
        `SELECT o.id FROM orders AS o JOIN checkout_payments AS p ON p.order_id = o.id
         WHERE p.reference = $1 FOR UPDATE OF o`,
        [event.reference],
      );
      const {
        rows: [row],
      } = await client.query<PaymentRow>(
        `SELECT p.*, ${cancelledOrder} FROM checkout_payments AS p WHERE reference = $1 FOR UPDATE`,
        [event.reference],
      );
      const newLiqPayAttempt =
        row &&
        row.provider === 'liqpay' &&
        !row.closed_unpaid &&
        event.currentAttemptVerified === true &&
        !['paid', 'reversed'].includes(row.status) &&
        event.providerTime > Number(row.provider_time);
      if (
        !row ||
        row.provider !== event.provider ||
        Number(row.amount) !== event.amount ||
        event.currency !== 'UAH' ||
        (row.provider_id && row.provider_id !== event.providerId && !newLiqPayAttempt)
      ) {
        throw new BusinessError('validation', 'Payment callback does not match a saved session');
      }

      const current = map(row);
      if (event.providerTime < current.providerTime) {
        return;
      }
      const status = nextStatus(current, event);
      const newlyClosed =
        !current.closedUnpaid &&
        event.closedUnpaid === true &&
        (status === 'expired' || status === 'failed') &&
        status === event.status;
      const newlyPaid = status === 'paid' && current.status !== 'paid';
      const expiresAt = event.expiresAt ?? current.expiresAt;
      if (
        status === current.status &&
        event.providerId === current.providerId &&
        event.providerTime === current.providerTime &&
        !newlyClosed &&
        expiresAt === current.expiresAt
      ) {
        return;
      }
      await client.query(
        `UPDATE checkout_payments SET provider_id = $2, status = $3, provider_time = $4,
           closed_unpaid = $5, expires_at = $6, paid_confirmed = paid_confirmed OR $3 = 'paid',
           updated_at = now() WHERE order_id = $1`,
        [
          current.orderId,
          event.providerId,
          status,
          event.providerTime,
          Boolean(newlyClosed || current.closedUnpaid),
          expiresAt ?? null,
        ],
      );

      if (newlyClosed || (newlyPaid && current.cancelled)) {
        await finishReservation(client, current.orderId);
      }
      if (newlyPaid) {
        await notifyPayment(client, current.orderId, 'payment.paid');
      }
      if (
        (newlyPaid && (current.cancelled || current.closedUnpaid)) ||
        (status !== current.status && ['reconciliation_required', 'reversed'].includes(status))
      ) {
        await notifyPayment(client, current.orderId, 'payment.review');
      } else if (!newlyPaid && (status !== current.status || newlyClosed)) {
        await recordChange(client, { type: 'orders.changed' });
      }
    });
  }

  async claimDue(): Promise<PaymentRecord[]> {
    const { rows } = await this.pool.query<PaymentRow>(
      `WITH due AS (
         SELECT order_id FROM checkout_payments
         WHERE provider <> 'cod' AND NOT closed_unpaid AND next_check_at <= now()
           AND status IN ('creating', 'pending', 'failed', 'expired', 'reconciliation_required')
           AND (status <> 'creating' OR created_at < now() - interval '1 minute')
         ORDER BY next_check_at, order_id LIMIT 4 FOR UPDATE SKIP LOCKED
       )
       UPDATE checkout_payments AS p SET next_check_at = now() + CASE
         WHEN p.created_at < now() - interval '15 minutes' THEN interval '15 minutes'
         ELSE interval '1 minute' END
       FROM due WHERE p.order_id = due.order_id RETURNING p.*`,
    );
    return rows.map(map);
  }

  async reviewOutstanding(orderId: string): Promise<void> {
    await inventoryTransaction(this.pool, async (client) => {
      const outstanding = await client.query(
        `SELECT order_id FROM checkout_payments WHERE order_id = $1 AND NOT closed_unpaid
         AND status IN ('pending', 'failed', 'expired', 'reconciliation_required')
         AND (created_at < now() - interval '15 minutes' OR expires_at <= now())
         AND NOT EXISTS (SELECT 1 FROM admin_notifications WHERE dedup_key = $2) FOR UPDATE`,
        [orderId, `payment.review:${orderId}`],
      );
      if (outstanding.rowCount) {
        await notifyPayment(client, orderId, 'payment.review');
      }
    });
  }
}
