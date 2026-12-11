import type { Product } from '../domain/product';

export interface CatalogReader {
  list(): Promise<Product[]>;
  findById(id: string): Promise<Product | undefined>;
  findBySlug(slug: string): Promise<Product | undefined>;
}

export interface StorefrontCatalogReader {
  listForStorefront(): Promise<Product[]>;
  findForStorefrontBySlug(slug: string): Promise<Product | undefined>;
}
