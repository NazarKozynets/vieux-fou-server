import type { Pool } from 'pg';
import { BusinessError } from '../../../shared/domain/business-error';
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
  };
}

export class PostgresPaymentsRepository implements PaymentRepository {
  constructor(private readonly pool: Pool) {}

  async find(orderId: string): Promise<PaymentRecord | undefined> {
    const result = await this.pool.query<PaymentRow>(
      'SELECT * FROM checkout_payments WHERE order_id = $1',
      [orderId],
    );
    return result.rows[0] && map(result.rows[0]);
  }

  async reserve(record: PaymentRecord): Promise<{ acquired: boolean; record: PaymentRecord }> {
    const result = await this.pool.query<PaymentRow>(
      'INSERT INTO checkout_payments (order_id, reference, provider, amount, status, test_mode) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (order_id) DO NOTHING RETURNING *',
      [
        record.orderId,
        record.reference,
        record.provider,
        record.amount,
        record.status,
        record.testMode,
      ],
    );
    const winner = result.rows[0] ? map(result.rows[0]) : await this.find(record.orderId);
    if (
      !winner ||
      winner.amount !== record.amount ||
      winner.provider !== record.provider ||
      winner.reference !== record.reference
    ) {
      throw new BusinessError('conflict', 'Payment reservation mismatch');
    }
    return { acquired: Boolean(result.rows[0]), record: winner };
  }

  async attach(
    orderId: string,
    providerId: string | undefined,
    checkout: Checkout,
  ): Promise<PaymentRecord> {
    // A fast webhook may have already settled the invoice before create responds.
    const result = await this.pool.query<PaymentRow>(
      "UPDATE checkout_payments SET provider_id = COALESCE(provider_id, $2), checkout = $3::jsonb, status = CASE WHEN status = 'creating' OR (status = 'reconciliation_required' AND provider_id IS NULL) THEN 'pending' ELSE status END, updated_at = now() WHERE order_id = $1 AND (provider_id IS NULL OR provider_id = $2 OR $2 IS NULL) RETURNING *",
      [orderId, providerId ?? null, JSON.stringify(checkout)],
    );
    if (!result.rows[0]) {
      throw new Error('Payment invoice mismatch');
    }
    return map(result.rows[0]);
  }

  async markUncertain(orderId: string): Promise<PaymentRecord> {
    const result = await this.pool.query<PaymentRow>(
      "UPDATE checkout_payments SET status = CASE WHEN status = 'creating' THEN 'reconciliation_required' ELSE status END, updated_at = now() WHERE order_id = $1 RETURNING *",
      [orderId],
    );
    if (!result.rows[0]) {
      throw new Error('Payment reservation missing');
    }
    return map(result.rows[0]);
  }

  async reconcile(event: PaymentEvent): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query<PaymentRow>(
        'SELECT * FROM checkout_payments WHERE reference = $1 FOR UPDATE',
        [event.reference],
      );
      const row = result.rows[0];
      const newLiqPayAttempt =
        row &&
        row.provider === 'liqpay' &&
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
      const status = nextStatus(current, event);
      await client.query(
        'UPDATE checkout_payments SET provider_id = $2, status = $3, provider_time = GREATEST(provider_time, $4), updated_at = now() WHERE order_id = $1',
        [current.orderId, event.providerId, status, event.providerTime],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
