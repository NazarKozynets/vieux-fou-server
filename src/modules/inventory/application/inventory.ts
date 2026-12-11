import type { Size } from '../../catalog/domain/product';

export const INVENTORY = Symbol('Inventory');
export const inventorySizes = ['XS', 'S', 'M', 'L', 'XL'] as const satisfies readonly Size[];
export const maxPhysical = 2147483647;

export interface InventoryPosition {
  size: Size;
  physical: number | null;
  reserved: number;
  available: number;
  version: number;
}

export interface PhysicalCount {
  physical: number;
  expectedVersion: number;
}

export interface Inventory {
  list(productId: string): Promise<{ items: InventoryPosition[] }>;
  setPhysical(productId: string, size: Size, change: PhysicalCount): Promise<InventoryPosition>;
}
