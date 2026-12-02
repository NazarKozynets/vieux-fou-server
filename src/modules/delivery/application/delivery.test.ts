import { describe, expect, it } from 'vitest';
import { BrowseDeliveryUseCase } from './browse-delivery';
import { ResolveDeliveryUseCase } from './resolve-delivery';
import type { DeliveryDirectory } from './delivery-directory';

const directory: DeliveryDirectory = {
  options: () => ({ country: 'UA', carriers: [] }),
  cities: async () => ({ items: [], hasMore: false }),
  branches: async () => ({ items: [], hasMore: false }),
  resolve: async (selection) => ({
    ...selection,
    cityName: 'Тестове',
    branchName: 'Відділення',
    address: 'Тестова 1',
  }),
};

describe('delivery use cases', () => {
  it('rejects unbounded searches and invalid pages before directory access', async () => {
    const browse = new BrowseDeliveryUseCase(directory);
    for (const query of [
      { q: '' },
      { q: 'a' },
      { q: 'x'.repeat(101) },
      { page: 0 },
      { page: 101 },
      { page: 1.5 },
      { carrier: 'unknown' },
    ]) {
      await expect(
        browse.cities({ carrier: 'nova_poshta', q: 'Тест', page: 1, ...query } as Parameters<
          typeof browse.cities
        >[0]),
      ).rejects.toMatchObject({ code: 'validation' });
    }
  });

  it('validates carrier-specific opaque identifiers and Ukraine before resolving', async () => {
    const resolve = new ResolveDeliveryUseCase(directory);
    for (const selection of [
      { country: 'PL', carrier: 'ukrposhta', cityId: '123:456', branchId: '01234:789' },
      { country: 'UA', carrier: 'ukrposhta', cityId: '123:456&injected=1', branchId: '01234:789' },
      { country: 'UA', carrier: 'nova_poshta', cityId: '123:456', branchId: '01234:789' },
    ]) {
      await expect(
        resolve.execute(selection as Parameters<typeof resolve.execute>[0]),
      ).rejects.toMatchObject({ code: 'validation' });
    }
    expect(
      await resolve.execute({
        country: 'UA',
        carrier: 'ukrposhta',
        cityId: '123:456',
        branchId: '01234:789',
      }),
    ).toMatchObject({ address: 'Тестова 1' });
  });
});
