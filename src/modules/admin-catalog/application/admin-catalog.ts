import { BusinessError } from '../../../shared/domain/business-error';
import type { CatalogModel, Product } from '../../catalog/domain/product';

export type AdminProduct = Product & { active: boolean };
export type AdminProductInput = Omit<
  AdminProduct,
  'id' | 'modelName' | 'measurements' | 'availability'
>;
export type CatalogModelInput = Omit<CatalogModel, 'id'>;

export interface AdminCatalogSnapshot {
  items: AdminProduct[];
  models: CatalogModel[];
}

export interface CatalogEditor {
  listForAdmin(): Promise<AdminCatalogSnapshot>;
  createProduct(product: AdminProduct): Promise<AdminProduct>;
  updateProduct(product: AdminProduct): Promise<AdminProduct | undefined>;
  listModels(): Promise<CatalogModel[]>;
  updateModel(id: string, input: CatalogModelInput): Promise<CatalogModel | undefined>;
}

export class AdminCatalog {
  constructor(
    private readonly catalog: CatalogEditor,
    private readonly createId: () => string,
  ) {}

  list(): Promise<AdminCatalogSnapshot> {
    return this.catalog.listForAdmin();
  }

  create(input: AdminProductInput): Promise<AdminProduct> {
    return this.catalog.createProduct({ ...input, id: this.createId() });
  }

  async update(id: string, input: AdminProductInput): Promise<AdminProduct> {
    const product = await this.catalog.updateProduct({ ...input, id });
    if (!product) {
      throw new BusinessError('not_found', 'Product not found');
    }
    return product;
  }

  listModels(): Promise<CatalogModel[]> {
    return this.catalog.listModels();
  }

  async updateModel(id: string, input: CatalogModelInput): Promise<CatalogModel> {
    const model = await this.catalog.updateModel(id, input);
    if (!model) {
      throw new BusinessError('not_found', 'Catalog model not found');
    }
    return model;
  }
}
