import { BusinessError } from '../../../shared/domain/business-error';
import type { StorefrontCatalogReader } from './catalog-reader';

export class GetCatalogUseCase {
  constructor(private readonly catalog: StorefrontCatalogReader) {}

  list() {
    return this.catalog.listForStorefront();
  }

  async bySlug(slug: string) {
    const product = await this.catalog.findForStorefrontBySlug(slug);
    if (!product) {
      throw new BusinessError('not_found', 'Вещь не найдена');
    }
    return product;
  }
}
