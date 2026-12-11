import type { Pool, PoolClient } from 'pg';
import { recordChange } from '../../../infrastructure/database/record-change';
import { BusinessError } from '../../../shared/domain/business-error';
import { inventoryTransaction } from '../../inventory/infrastructure/inventory-transaction';
import {
  finishReservation,
  restockReturns,
} from '../../inventory/infrastructure/postgres-inventory';
import type { Customer, OrderReceipt } from '../../orders/domain/order';
import type {
  AdminOrderDetail,
  AdminOrderListQuery,
  AdminOrderPage,
  AdminOrdersStore,
  AdminOrderSummary,
  AdminOverview,
  OrderReturn,
  ReceiveOrderReturn,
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
  closed_unpaid: boolean;
  paid_confirmed: boolean;
  returns: OrderReturn[];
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

async function lockOrder(client: PoolClient, id: string): Promise<void> {
  const order = await client.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [id]);
  if (!order.rowCount) {
    throw new BusinessError('not_found', 'Order not found');
  }
}

function returnKey(item: Pick<OrderReturn, 'productId' | 'size'>): string {
  return JSON.stringify([item.productId, item.size]);
}

function groupReturns(items: ReceiveOrderReturn['items']): OrderReturn[] {
  const grouped = new Map<string, OrderReturn>();
  for (const { productId, size, quantity, sellable } of items) {
    const key = returnKey({ productId, size });
    const line = grouped.get(key) ?? { productId, size, received: 0, sellable: 0 };
    line.received += quantity;
    line.sellable += sellable ? quantity : 0;
    grouped.set(key, line);
  }
  return [...grouped].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, line]) => line);
}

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
    ...(row.returns.length ? { returns: row.returns } : {}),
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

    return inventoryTransaction(this.pool, async (client) => {
      await lockOrder(client, id);
      const row = await this.readDetail(id, client);
      const current = { status: row.fulfillment_status, trackingNumber: row.tracking_number };
      const next = updateFulfillment(current, patch, row.can_dispatch);
      if (next.status !== current.status || next.trackingNumber !== current.trackingNumber) {
        const shipped = next.status === 'shipped' && current.status !== 'shipped';
        const cancelled = next.status === 'cancelled' && current.status !== 'cancelled';
        if (shipped) {
          await finishReservation(client, id, row.receipt.items);
        }
        if (
          cancelled &&
          (row.closed_unpaid ||
            row.paid_confirmed ||
            ['cod_due', 'paid'].includes(row.payment_status))
        ) {
          await finishReservation(client, id);
        }
        await client.query(
          `INSERT INTO admin_order_fulfillment (order_id, status, tracking_number) VALUES ($1, $2, $3)
           ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, tracking_number = EXCLUDED.tracking_number`,
          [id, next.status, next.trackingNumber],
        );
        await recordChange(client, {
          type: 'orders.changed',
          ...(cancelled && {
            notification: {
              key: `order.cancelled:${id}`,
              kind: 'order.cancelled',
              title: 'Замовлення скасовано',
              message: row.number,
              orderId: id,
            },
          }),
        });
      }
      return mapDetail({
        ...row,
        fulfillment_status: next.status,
        tracking_number: next.trackingNumber,
      });
    });
  }

  async receiveReturn(id: string, request: ReceiveOrderReturn): Promise<AdminOrderDetail> {
    return inventoryTransaction(this.pool, async (client) => {
      await lockOrder(client, id);
      const row = await this.readDetail(id, client);
      const lines = groupReturns(request.items);
      const payload = JSON.stringify(lines);
      const replay = await client.query<{ matches: boolean }>(
        `SELECT lines = $3::jsonb AS matches FROM inventory_returns WHERE order_id = $1 AND request_id = $2`,
        [id, request.requestId, payload],
      );
      if (replay.rows[0]) {
        if (!replay.rows[0].matches) {
          throw new BusinessError('conflict', 'Дані цього повернення вже збережено');
        }
        return mapDetail(row);
      }
      if (
        row.receipt.status !== 'placed' ||
        row.payment_test_mode ||
        !['shipped', 'delivered', 'returned'].includes(row.fulfillment_status)
      ) {
        throw new BusinessError('conflict', 'Повернення доступне після відправлення');
      }

      const remaining = new Map<string, number>();
      for (const item of row.receipt.items) {
        const key = returnKey(item);
        remaining.set(key, (remaining.get(key) ?? 0) + item.quantity);
      }
      for (const item of [...row.returns, ...lines]) {
        const key = returnKey(item);
        const quantity = (remaining.get(key) ?? 0) - item.received;
        if (quantity < 0) {
          throw new BusinessError(
            'conflict',
            `Кількість перевищує відправлену: ${item.productId}, ${item.size}`,
          );
        }
        remaining.set(key, quantity);
      }
      await restockReturns(
        client,
        lines.flatMap(({ productId, size, sellable }) =>
          sellable ? [{ productId, size, quantity: sellable }] : [],
        ),
      );
      await client.query(
        'INSERT INTO inventory_returns (order_id, request_id, lines) VALUES ($1, $2, $3::jsonb)',
        [id, request.requestId, payload],
      );
      if ([...remaining.values()].every((quantity) => quantity === 0)) {
        await client.query(
          "UPDATE admin_order_fulfillment SET status = 'returned' WHERE order_id = $1",
          [id],
        );
      }
      await recordChange(client, {
        type: 'orders.changed',
        notification: {
          key: `order.returned:${id}:${request.requestId}`,
          kind: 'order.returned',
          title: 'Повернення прийнято',
          message: row.number,
          orderId: id,
        },
      });
      return mapDetail(await this.readDetail(id, client));
    });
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
      `SELECT ${summaryColumns}, o.receipt, o.customer, ${canDispatch} AS can_dispatch,
         COALESCE(p.closed_unpaid, false) AS closed_unpaid,
         COALESCE(p.paid_confirmed, false) AS paid_confirmed, COALESCE((
           SELECT jsonb_agg(summary ORDER BY summary."productId", summary.size) FROM (
             SELECT line->>'productId' AS "productId", line->>'size' AS size,
               SUM((line->>'received')::integer) AS received, SUM((line->>'sellable')::integer) AS sellable
             FROM inventory_returns AS r CROSS JOIN LATERAL jsonb_array_elements(r.lines) AS entries(line)
             WHERE r.order_id = o.id GROUP BY 1, 2
           ) AS summary
         ), '[]'::jsonb) AS returns
       ${joins} WHERE o.id = $1`,
      [id],
    );
    if (!rows[0]) {
      throw new BusinessError('not_found', 'Order not found');
    }
    return rows[0];
  }
}
