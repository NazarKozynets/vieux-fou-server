import { BusinessError } from '../../../shared/domain/business-error';
import type { Product } from '../../catalog/domain/product';

export type AdminProduct = Product & { active: boolean };
export type AdminProductInput = Omit<AdminProduct, 'id'>;

export interface CatalogEditor {
  listForAdmin(): Promise<AdminProduct[]>;
  createProduct(product: Product, active: boolean): Promise<boolean>;
  updateProduct(
    product: Product,
    active: boolean,
  ): Promise<'updated' | 'missing' | 'slug-conflict'>;
}

export class AdminCatalog {
  constructor(
    private readonly catalog: CatalogEditor,
    private readonly createId: () => string,
  ) {}

  list(): Promise<AdminProduct[]> {
    return this.catalog.listForAdmin();
  }

  async create({ active, ...fields }: AdminProductInput): Promise<AdminProduct> {
    const product: Product = { ...fields, id: this.createId() };
    if (!(await this.catalog.createProduct(product, active))) {
      throw new BusinessError('conflict', 'A product with this slug already exists');
    }
    return { ...product, active };
  }

  async update(id: string, { active, ...fields }: AdminProductInput): Promise<AdminProduct> {
    const product: Product = { ...fields, id };
    const result = await this.catalog.updateProduct(product, active);
    if (result === 'missing') {
      throw new BusinessError('not_found', 'Product not found');
    }
    if (result === 'slug-conflict') {
      throw new BusinessError('conflict', 'A product with this slug already exists');
    }
    return { ...product, active };
  }
}
