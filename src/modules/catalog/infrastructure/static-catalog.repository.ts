import type { CatalogReader, StorefrontCatalogReader } from '../application/catalog-reader';
import { products } from './products';

export class StaticCatalogRepository implements CatalogReader, StorefrontCatalogReader {
  async list() {
    return structuredClone(products);
  }

  async findById(id: string) {
    return structuredClone(products.find((product) => product.id === id));
  }

  async findBySlug(slug: string) {
    return structuredClone(products.find((product) => product.slug === slug));
  }

  listForStorefront() {
    return this.list();
  }

  findForStorefrontBySlug(slug: string) {
    return this.findBySlug(slug);
  }
}
