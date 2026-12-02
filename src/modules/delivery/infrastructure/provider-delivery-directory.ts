import type { DeliveryDirectory } from '../application/delivery-directory';
import type { DeliveryProvider } from '../application/delivery-provider';
import type {
  BranchOption,
  BranchQuery,
  Carrier,
  CityOption,
  CityQuery,
  DeliveryOptions,
  DeliverySelection,
  DeliverySnapshot,
  DirectoryPage,
} from '../domain/delivery';
import { BoundedCache } from './bounded-cache';
import { unavailable } from './provider-error';

export class ProviderDeliveryDirectory implements DeliveryDirectory {
  private readonly cityCache = new BoundedCache<DirectoryPage<CityOption>>();
  private readonly branchCache = new BoundedCache<DirectoryPage<BranchOption>>();
  private readonly resolutions = new BoundedCache<DeliverySnapshot>();

  constructor(private readonly providers: DeliveryProvider[]) {}

  options(): DeliveryOptions {
    return {
      country: 'UA',
      carriers: this.providers.map(({ carrier, available }) => ({ id: carrier, available })),
    };
  }

  async cities(query: CityQuery): Promise<DirectoryPage<CityOption>> {
    const provider = this.provider(query.carrier);
    return this.cityCache.get(JSON.stringify(query), () => provider.cities(query.q, query.page));
  }

  async branches(query: BranchQuery): Promise<DirectoryPage<BranchOption>> {
    const provider = this.provider(query.carrier);
    return this.branchCache.get(JSON.stringify(query), () =>
      provider.branches(query.cityId, query.q, query.page),
    );
  }

  async resolve(selection: DeliverySelection): Promise<DeliverySnapshot> {
    const provider = this.provider(selection.carrier);
    // Checkout always revalidates active status; only concurrent identical requests coalesce.
    return this.resolutions.get(JSON.stringify(selection), () => provider.resolve(selection), 0);
  }

  private provider(carrier: Carrier): DeliveryProvider {
    const provider = this.providers.find((candidate) => candidate.carrier === carrier);
    if (!provider?.available) {
      throw unavailable();
    }
    return provider;
  }
}
