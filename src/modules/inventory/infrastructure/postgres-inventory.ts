import type { Pool, PoolClient } from 'pg';
import { recordChange } from '../../../infrastructure/database/record-change';
import { BusinessError } from '../../../shared/domain/business-error';
import type { Size } from '../../catalog/domain/product';
import type { CartItem } from '../../orders/domain/order';
import {
  inventorySizes,
  maxPhysical,
  type Inventory,
  type InventoryPosition,
  type PhysicalCount,
} from '../application/inventory';
import { inventoryTransaction } from './inventory-transaction';

interface PositionRow {
  size: Size;
  physical: number | null;
  reserved: number;
  version: string;
  blocked: boolean;
}

const blockedPosition = `EXISTS (SELECT 1 FROM inventory_unmatched_legacy_lines AS unmatched
  WHERE unmatched.product_id = p.product_id AND unmatched.size = p.size) AS blocked`;

function position(row: PositionRow): InventoryPosition {
  return {
    size: row.size,
    physical: row.physical,
    reserved: row.reserved,
    available: row.blocked ? 0 : Math.max(0, (row.physical ?? 0) - row.reserved),
    version: Number(row.version),
  };
}

function sorted<T extends Pick<CartItem, 'productId' | 'size'>>(items: readonly T[]): T[] {
  // Every mutation locks positions in the same order, even for reversed cart input.
  return [...items].sort((a, b) => {
    if (a.productId !== b.productId) {
      return a.productId < b.productId ? -1 : 1;
    }
    return a.size === b.size ? 0 : a.size < b.size ? -1 : 1;
  });
}

function combined(items: readonly CartItem[]): CartItem[] {
  const lines = new Map<string, CartItem>();
  for (const { productId, size, quantity } of items) {
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new BusinessError('conflict', 'Не вдалося визначити кількість товару в замовленні');
    }
    const key = JSON.stringify([productId, size]);
    lines.set(key, { productId, size, quantity: (lines.get(key)?.quantity ?? 0) + quantity });
  }
  return sorted([...lines.values()]);
}

async function configuredProduct(client: PoolClient, productId: string) {
  const { rows } = await client.query<{ sizes: Size[]; active: boolean }>(
    `SELECT payload::jsonb->'sizes' AS sizes, active FROM catalog WHERE id = $1 FOR SHARE`,
    [productId],
  );
  return rows[0];
}

async function lockPosition(client: PoolClient, productId: string, size: Size) {
  await client.query(
    `INSERT INTO inventory_positions (product_id, size) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [productId, size],
  );
  const current = await readLockedPosition(client, productId, size);
  if (!current) {
    throw new Error('Inventory position missing');
  }
  return current;
}

async function readLockedPosition(client: PoolClient, productId: string, size: Size) {
  const { rows } = await client.query<PositionRow>(
    `SELECT size, physical, reserved, version, ${blockedPosition} FROM inventory_positions AS p
     WHERE product_id = $1 AND size = $2 FOR UPDATE`,
    [productId, size],
  );
  return rows[0] && position(rows[0]);
}

async function writePosition(
  client: PoolClient,
  productId: string,
  previous: InventoryPosition,
  physical: number | null,
  reserved: number,
): Promise<InventoryPosition> {
  const { rows } = await client.query<PositionRow>(
    `UPDATE inventory_positions AS p SET physical = $3, reserved = $4, version = version + 1
     WHERE product_id = $1 AND size = $2 RETURNING size, physical, reserved, version, ${blockedPosition}`,
    [productId, previous.size, physical, reserved],
  );
  const next = position(rows[0]);
  const soldOut = previous.available > 0 && next.available === 0;
  const shortage =
    physical !== null &&
    reserved > physical &&
    (previous.physical === null || previous.reserved <= previous.physical);
  const kind = shortage ? 'stock.shortage' : soldOut ? 'stock.sold_out' : undefined;
  await recordChange(client, {
    type: 'catalog.changed',
    ...(kind && {
      notification: {
        key: `${kind}:${productId}:${next.size}:${next.version}`,
        kind,
        title: shortage ? 'Бракує зарезервованого товару' : 'Розмір закінчився',
        message: `${productId}, ${next.size}`,
        productId,
      },
    }),
  });
  return next;
}

export class PostgresInventory implements Inventory {
  constructor(private readonly pool: Pool) {}

  async list(productId: string): Promise<{ items: InventoryPosition[] }> {
    const { rows } = await this.pool.query<PositionRow | { size: null }>(
      `SELECT sizes.size, p.physical, COALESCE(p.reserved, 0) AS reserved,
         COALESCE(p.version, 0) AS version, ${blockedPosition}
       FROM catalog AS c
       LEFT JOIN LATERAL jsonb_array_elements_text(c.payload::jsonb->'sizes')
         WITH ORDINALITY AS sizes(size, ordering) ON true
       LEFT JOIN inventory_positions AS p ON p.product_id = c.id AND p.size = sizes.size
       WHERE c.id = $1 ORDER BY sizes.ordering`,
      [productId],
    );
    if (!rows.length) {
      throw new BusinessError('not_found', 'Товар не знайдено');
    }
    return { items: rows.flatMap((row) => (row.size === null ? [] : [position(row)])) };
  }

  async setPhysical(productId: string, size: Size, change: PhysicalCount) {
    return inventoryTransaction(this.pool, async (client) => {
      const product = await configuredProduct(client, productId);
      if (!product?.sizes.includes(size)) {
        throw new BusinessError('not_found', 'Розмір товару не знайдено');
      }

      const current = await lockPosition(client, productId, size);
      if (current.version !== change.expectedVersion) {
        throw new BusinessError('conflict', 'Залишки змінилися. Оновіть дані та повторіть');
      }
      if (current.physical === change.physical) {
        return current;
      }
      return writePosition(client, productId, current, change.physical, current.reserved);
    });
  }
}

export async function reserveStock(
  client: PoolClient,
  orderId: string,
  items: readonly CartItem[],
) {
  const lines = combined(items);
  // Catalog rows are locked before any position so a size cannot disappear mid-checkout.
  const products = new Map<string, Awaited<ReturnType<typeof configuredProduct>>>();
  for (const productId of new Set(lines.map((item) => item.productId))) {
    products.set(productId, await configuredProduct(client, productId));
  }

  for (const { productId, size, quantity } of lines) {
    const product = products.get(productId);
    const unavailable = () =>
      new BusinessError('conflict', `Недостатньо товару: ${productId}, ${size}`);
    if (!product?.active || !product.sizes.includes(size) || !inventorySizes.includes(size)) {
      throw unavailable();
    }
    const current = await lockPosition(client, productId, size);
    if (current.available < quantity) {
      throw unavailable();
    }
    await client.query(
      `INSERT INTO inventory_reservations (order_id, product_id, size, quantity) VALUES ($1, $2, $3, $4)`,
      [orderId, productId, size, quantity],
    );
    await writePosition(client, productId, current, current.physical, current.reserved + quantity);
  }
}

export async function finishReservation(
  client: PoolClient,
  orderId: string,
  shippedItems?: readonly CartItem[],
): Promise<void> {
  const { rows } = await client.query<CartItem>(
    `SELECT product_id AS "productId", size, quantity FROM inventory_reservations WHERE order_id = $1`,
    [orderId],
  );
  const { rows: unmatched } = await client.query<Omit<CartItem, 'quantity'>>(
    `SELECT product_id AS "productId", size FROM inventory_unmatched_legacy_lines WHERE order_id = $1`,
    [orderId],
  );
  const lines = sorted(rows);
  if (shippedItems) {
    const shipment = combined(shippedItems);
    if (
      !shipment.length ||
      unmatched.length ||
      shipment.length !== lines.length ||
      shipment.some((item, index) => {
        const line = lines[index];
        return (
          line.productId !== item.productId ||
          line.size !== item.size ||
          line.quantity !== item.quantity
        );
      })
    ) {
      throw new BusinessError('conflict', 'Не всі позиції замовлення зарезервовано');
    }
  }

  for (const { productId, size, quantity } of sorted([
    ...lines,
    ...unmatched.map((item) => ({ ...item, quantity: 0 })),
  ])) {
    if (quantity === 0) {
      const current = await readLockedPosition(client, productId, size);
      await client.query(
        'DELETE FROM inventory_unmatched_legacy_lines WHERE order_id = $1 AND product_id = $2 AND size = $3',
        [orderId, productId, size],
      );
      if (current) {
        await writePosition(client, productId, current, current.physical, current.reserved);
      }
      continue;
    }
    const current = await lockPosition(client, productId, size);
    let physical = current.physical;
    if (shippedItems) {
      if (physical === null || physical < quantity) {
        throw new BusinessError('conflict', `Недостатній фізичний залишок: ${productId}, ${size}`);
      }
      physical -= quantity;
    }
    await writePosition(client, productId, current, physical, current.reserved - quantity);
  }
  await client.query('DELETE FROM inventory_reservations WHERE order_id = $1', [orderId]);
}

export async function restockReturns(
  client: PoolClient,
  items: readonly CartItem[],
): Promise<void> {
  const lines = sorted(items);
  const products = new Map<string, Awaited<ReturnType<typeof configuredProduct>>>();
  for (const productId of new Set(lines.map((item) => item.productId))) {
    products.set(productId, await configuredProduct(client, productId));
  }
  for (const { productId, size, quantity } of lines) {
    if (!products.get(productId) || !inventorySizes.includes(size)) {
      throw new BusinessError('conflict', `Розмір повернення не знайдено: ${productId}, ${size}`);
    }
    const current = await lockPosition(client, productId, size);
    if (current.physical === null) {
      throw new BusinessError(
        'conflict',
        `Спочатку внесіть фізичний залишок: ${productId}, ${size}`,
      );
    }
    if (current.physical + quantity > maxPhysical) {
      throw new BusinessError('conflict', `Фізичний залишок завеликий: ${productId}, ${size}`);
    }
    await writePosition(client, productId, current, current.physical + quantity, current.reserved);
  }
}
