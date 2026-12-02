import type { DeliveryDirectory } from './delivery-directory';
import type {
  BranchOption,
  BranchQuery,
  CityOption,
  CityQuery,
  DeliveryOptions,
  DirectoryPage,
} from '../domain/delivery';
import { validateCarrier, validateCityId, validateSearch } from '../domain/validation';

export class BrowseDeliveryUseCase {
  constructor(private readonly directory: DeliveryDirectory) {}

  options(): DeliveryOptions {
    return this.directory.options();
  }

  async cities(query: CityQuery): Promise<DirectoryPage<CityOption>> {
    validateCarrier(query.carrier);
    const q = query.q.trim();
    validateSearch(q, query.page, 2);
    return this.directory.cities({ ...query, q });
  }

  async branches(query: BranchQuery): Promise<DirectoryPage<BranchOption>> {
    validateCarrier(query.carrier);
    validateCityId(query.carrier, query.cityId);
    const q = query.q.trim();
    validateSearch(q, query.page, 0);
    return this.directory.branches({ ...query, q });
  }
}
