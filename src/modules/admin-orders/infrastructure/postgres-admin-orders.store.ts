import type { Pool, PoolClient } from 'pg';
import { BusinessError } from '../../../shared/domain/business-error';
import type { Customer, OrderReceipt } from '../../orders/domain/order';
import type {
  AdminOrderDetail,
  AdminOrderListQuery,
  AdminOrderPage,
  AdminOrdersStore,
  AdminOrderSummary,
  AdminOverview,
} from '../application/admin-orders-store';
import { updateFulfillment, type Fulfillment, type FulfillmentStatus } from '../domain/fulfillment';

interface SummaryRow {
  id: string;
  number: string;
  customer_name: string;
  created_at: string;
  order_total: string;
  fulfillment_status: FulfillmentStatus;
  payment_status: AdminOrderSummary['paymentStatus'];
  payment_test_mode: boolean;
  tracking_number: string | null;
}

interface DetailRow extends SummaryRow {
  receipt: OrderReceipt;
  customer: Customer;
  can_dispatch: boolean;
}

const fulfillmentStatus = "COALESCE(f.status, 'new')";
// Older COD sessions inherited the global bank test flag. They still represent real orders.
const bankTestPayment = "COALESCE(p.provider <> 'cod' AND p.test_mode, false)";
const realPurchase = `(COALESCE(o.receipt->>'status' = 'placed', false) AND NOT ${bankTestPayment})`;
const confirmedPayment = `(${realPurchase} AND COALESCE(p.status = 'paid' AND p.provider <> 'cod', false))`;
const canDispatch = `(${confirmedPayment} OR (${realPurchase} AND COALESCE(p.status = 'cod_due' AND p.provider = 'cod', false)))`;
const joins = `FROM orders AS o
  LEFT JOIN admin_order_fulfillment AS f ON f.order_id = o.id
  LEFT JOIN checkout_payments AS p ON p.order_id = o.id`;
const summaryColumns = `o.id, o.receipt->>'number' AS number, o.customer->>'name' AS customer_name,
  o.receipt->>'createdAt' AS created_at, o.receipt->>'total' AS order_total,
  ${fulfillmentStatus} AS fulfillment_status, COALESCE(p.status, 'none') AS payment_status,
  ${bankTestPayment} AS payment_test_mode, f.tracking_number`;

function mapSummary(row: SummaryRow): AdminOrderSummary {
  return {
    id: row.id,
    number: row.number,
    customerName: row.customer_name,
    createdAt: row.created_at,
    total: Number(row.order_total),
    currency: 'UAH',
    fulfillmentStatus: row.fulfillment_status,
    paymentStatus: row.payment_status,
    paymentTestMode: row.payment_test_mode,
    trackingNumber: row.tracking_number,
  };
}

function mapDetail(row: DetailRow): AdminOrderDetail {
  const { receipt, customer } = row;
  const delivery = receipt.delivery;
  return {
    ...mapSummary(row),
    receipt: {
      id: receipt.id,
      number: receipt.number,
      subtotal: receipt.subtotal,
      shipping: receipt.shipping,
      total: receipt.total,
      currency: receipt.currency,
      status: receipt.status,
      paymentMethod: receipt.paymentMethod,
      delivery: delivery && {
        country: delivery.country,
        carrier: delivery.carrier,
        cityId: delivery.cityId,
        branchId: delivery.branchId,
        cityName: delivery.cityName,
        branchName: delivery.branchName,
        address: delivery.address,
        postcode: delivery.postcode,
      },
      items: receipt.items.map(({ productId, size, quantity, name, unitPrice }) => ({
        productId,
        size,
        quantity,
        name,
        unitPrice,
      })),
      createdAt: receipt.createdAt,
    },
    customer: {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      city: customer.city,
      address: customer.address,
    },
  };
}

export class PostgresAdminOrdersStore implements AdminOrdersStore {
  constructor(private readonly pool: Pool) {}

  async list({ q, status, payment, page, pageSize }: AdminOrderListQuery): Promise<AdminOrderPage> {
    const result = await this.pool.query<{ total: string } & (SummaryRow | { id: null })>(
      // The PostgreSQL 17 built-in UTF-8 collation also folds Cyrillic on C-locale databases.
      `WITH matching AS (
        SELECT o.id, o.created_at
        ${joins}
        WHERE ($1::text = '' OR o.id::text = lower($1) OR EXISTS (
          SELECT 1 FROM unnest(ARRAY[o.receipt->>'number', o.customer->>'name',
            o.customer->>'email', o.customer->>'phone', f.tracking_number]) AS searchable(value)
          WHERE strpos(lower(searchable.value COLLATE pg_catalog.pg_c_utf8),
            lower($1 COLLATE pg_catalog.pg_c_utf8)) > 0
        )) AND ($2::text IS NULL OR ${fulfillmentStatus} = $2)
          AND ($3::text IS NULL OR ${confirmedPayment} = ($3 = 'paid'))
      ), totals AS (SELECT COUNT(*) AS total FROM matching)
      SELECT totals.total, page_items.* FROM totals
      LEFT JOIN LATERAL (
        SELECT ${summaryColumns}, o.created_at AS sort_at
        ${joins}
        JOIN (SELECT id FROM matching ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5) AS page_ids
          ON page_ids.id = o.id
      ) AS page_items ON true
      ORDER BY page_items.sort_at DESC, page_items.id DESC`,
      [q ?? '', status ?? null, payment ?? null, pageSize, (page - 1) * pageSize],
    );

    return {
      items: result.rows.flatMap((row) => (row.id === null ? [] : [mapSummary(row)])),
      total: Number(result.rows[0].total),
      page,
      pageSize,
    };
  }

  async get(id: string): Promise<AdminOrderDetail> {
    return mapDetail(await this.readDetail(id, this.pool));
  }

  async update(id: string, patch: Partial<Fulfillment>): Promise<AdminOrderDetail> {
    if (patch.status === undefined && patch.trackingNumber === undefined) {
      throw new BusinessError('validation', 'A fulfillment change is required');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // The parent row also serializes updates before the first fulfillment record exists.
      const order = await client.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [id]);
      if (!order.rowCount) {
        throw new BusinessError('not_found', 'Order not found');
      }
      if (patch.status === 'shipped') {
        // Hold payment reconciliation until the dispatch decision commits.
        await client.query(
          'SELECT order_id FROM checkout_payments WHERE order_id = $1 FOR UPDATE',
          [id],
        );
      }

      const row = await this.readDetail(id, client);
      const current = { status: row.fulfillment_status, trackingNumber: row.tracking_number };
      const next = updateFulfillment(current, patch, row.can_dispatch);
      if (next.status !== current.status || next.trackingNumber !== current.trackingNumber) {
        await client.query(
          `INSERT INTO admin_order_fulfillment (order_id, status, tracking_number) VALUES ($1, $2, $3)
           ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, tracking_number = EXCLUDED.tracking_number`,
          [id, next.status, next.trackingNumber],
        );
      }
      const detail = mapDetail({
        ...row,
        fulfillment_status: next.status,
        tracking_number: next.trackingNumber,
      });
      await client.query('COMMIT');
      return detail;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async overview(): Promise<AdminOverview> {
    const { rows } = await this.pool.query<{
      order_count: string;
      paid_order_count: string;
      paid_total: string;
      to_ship_count: string;
    }>(`SELECT COUNT(*) FILTER (WHERE ${realPurchase}) AS order_count,
      COUNT(*) FILTER (WHERE ${confirmedPayment} AND ${fulfillmentStatus} NOT IN ('cancelled', 'returned')) AS paid_order_count,
      COALESCE(SUM((o.receipt->>'total')::numeric) FILTER (
        WHERE ${confirmedPayment} AND ${fulfillmentStatus} NOT IN ('cancelled', 'returned')
      ), 0) AS paid_total,
      COUNT(*) FILTER (WHERE ${fulfillmentStatus} = 'ready' AND ${canDispatch}) AS to_ship_count
      ${joins}`);
    const [row] = rows;

    return {
      orderCount: Number(row.order_count),
      paidOrderCount: Number(row.paid_order_count),
      paidTotal: Number(row.paid_total),
      toShipCount: Number(row.to_ship_count),
      currency: 'UAH',
    };
  }

  private async readDetail(id: string, connection: Pool | PoolClient): Promise<DetailRow> {
    const { rows } = await connection.query<DetailRow>(
      `SELECT ${summaryColumns}, o.receipt, o.customer, ${canDispatch} AS can_dispatch
       ${joins} WHERE o.id = $1`,
      [id],
    );
    if (!rows[0]) {
      throw new BusinessError('not_found', 'Order not found');
    }
    return rows[0];
  }
}
