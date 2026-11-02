import { BusinessError } from '../../../shared/domain/business-error';
import type { CatalogReader } from './catalog-reader';

export class GetCatalogUseCase {
  constructor(private readonly catalog: CatalogReader) {}

  list() {
    return this.catalog.list();
  }

  async bySlug(slug: string) {
    const product = await this.catalog.findBySlug(slug);
    if (!product) {
      throw new BusinessError('not_found', 'Вещь не найдена');
    }
    return product;
  }
}
