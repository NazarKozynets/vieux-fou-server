import type { DeliveryProvider } from '../application/delivery-provider';
import type {
  BranchOption,
  CityOption,
  DeliverySelection,
  DeliverySnapshot,
  DirectoryPage,
} from '../domain/delivery';
import { JsonTransport } from './json-transport';
import { invalidSelection, unavailable } from './provider-error';
import { record, required, rows, text, type ProviderRecord } from './provider-data';

interface NovaResponse {
  data: ProviderRecord[];
  total?: number;
}

export class NovaPoshtaProvider implements DeliveryProvider {
  readonly carrier = 'nova_poshta';
  readonly available: boolean;

  constructor(
    private readonly apiKey: string,
    private readonly http: JsonTransport,
  ) {
    this.available = Boolean(apiKey.trim());
  }

  async cities(q: string, page: number): Promise<DirectoryPage<CityOption>> {
    const result = await this.call('getCities', {
      FindByString: q,
      Page: String(page),
      Limit: '20',
    });
    return {
      items: result.data.slice(0, 20).map((row) => this.city(row)),
      hasMore: this.hasMore(result, page, 20),
    };
  }

  async branches(cityId: string, q: string, page: number): Promise<DirectoryPage<BranchOption>> {
    const result = await this.call('getWarehouses', {
      CityRef: cityId,
      FindByString: q,
      Page: String(page),
      Limit: '30',
      Language: 'UA',
    });
    return {
      items: result.data
        .slice(0, 30)
        .filter((row) => this.active(row, cityId))
        .map((row) => this.branch(row)),
      hasMore: this.hasMore(result, page, 30),
    };
  }

  async resolve(selection: DeliverySelection): Promise<DeliverySnapshot> {
    const cityResult = await this.call('getCities', {
      Ref: selection.cityId,
      Page: '1',
      Limit: '1',
    });
    const city = cityResult.data.find((row) => text(row.Ref) === selection.cityId);
    if (!city) {
      throw invalidSelection();
    }
    const branchResult = await this.call('getWarehouses', {
      Ref: selection.branchId,
      CityRef: selection.cityId,
      Page: '1',
      Limit: '1',
      Language: 'UA',
    });
    const row = branchResult.data.find(
      (candidate) =>
        text(candidate.Ref) === selection.branchId && this.active(candidate, selection.cityId),
    );
    if (!row) {
      throw invalidSelection();
    }
    const branch = this.branch(row);
    return {
      ...selection,
      cityName: this.city(city).name,
      branchName: branch.name,
      address: branch.address,
      ...(branch.postcode ? { postcode: branch.postcode } : {}),
    };
  }

  private city(row: ProviderRecord): CityOption {
    return {
      id: required(row.Ref),
      name: required(row.Description),
      region: required(row.AreaDescription),
    };
  }

  private active(row: ProviderRecord, cityId: string): boolean {
    return text(row.CityRef) === cityId && text(row.WarehouseStatus) === 'Working';
  }

  private branch(row: ProviderRecord): BranchOption {
    const postcode = text(row.PostalCodeUA);
    return {
      id: required(row.Ref),
      name: required(row.Description),
      address: required(row.ShortAddress),
      kind: text(row.CategoryOfWarehouse) === 'Postomat' ? 'locker' : 'branch',
      ...(/^\d{5}$/.test(postcode) ? { postcode } : {}),
    };
  }

  private hasMore(result: NovaResponse, page: number, limit: number): boolean {
    return result.total === undefined ? result.data.length >= limit : page * limit < result.total;
  }

  private async call(
    method: string,
    methodProperties: Record<string, string>,
  ): Promise<NovaResponse> {
    if (!this.available) {
      throw unavailable();
    }
    const response = record(
      await this.http.request(new URL('https://api.novaposhta.ua/v2.0/json/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          apiKey: this.apiKey,
          modelName: 'Address',
          calledMethod: method,
          methodProperties,
        }),
      }),
    );
    if (response.success !== true) {
      throw unavailable();
    }
    const info = response.info && !Array.isArray(response.info) ? record(response.info) : undefined;
    const total = info?.totalCount === undefined ? undefined : Number(info.totalCount);
    return {
      data: rows(response.data),
      ...(Number.isSafeInteger(total) && Number(total) >= 0 ? { total } : {}),
    };
  }
}
