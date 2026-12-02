import type { DeliveryProvider } from '../application/delivery-provider';
import type {
  BranchOption,
  CityOption,
  DeliverySelection,
  DeliverySnapshot,
  DirectoryPage,
} from '../domain/delivery';
import { BoundedCache } from './bounded-cache';
import { JsonTransport } from './json-transport';
import { record, required, rows, text, type ProviderRecord } from './provider-data';
import { invalidSelection, unavailable } from './provider-error';

export class UkrposhtaProvider implements DeliveryProvider {
  readonly carrier = 'ukrposhta';
  readonly available: boolean;
  private readonly cityCache = new BoundedCache<CityOption[]>(32, 8);
  private readonly officeCache = new BoundedCache<ProviderRecord[]>(32, 8);

  constructor(
    private readonly bearer: string,
    private readonly http: JsonTransport,
  ) {
    this.available = Boolean(bearer.trim());
  }

  async cities(q: string, page: number): Promise<DirectoryPage<CityOption>> {
    // The classifier documents no page/limit parameters. Cache only a typed-name query.
    const cities = await this.cityCache.get(q, async () => {
      const result = await this.call('get_city_by_region_id_and_district_id_and_city_ua', {
        city_ua: q,
      });
      return result.map((row) => ({
        id: `${required(row.REGION_ID)}:${required(row.CITY_ID)}`,
        name: required(row.CITY_UA),
        region: required(row.REGION_UA),
      }));
    });
    return this.page(cities, page, 20);
  }

  async branches(cityId: string, q: string, page: number): Promise<DirectoryPage<BranchOption>> {
    const [regionId, id] = cityId.split(':');
    const offices = await this.officeCache.get(cityId, () =>
      this.call('get_postoffices_by_city_id', { region_id: regionId, city_id: id }),
    );
    const needle = q.toLocaleLowerCase('uk-UA');
    const branches = offices
      .filter((row) => this.active(row, cityId))
      .map((row) => this.branch(row))
      .filter((branch) =>
        `${branch.name} ${branch.address} ${branch.postcode}`
          .toLocaleLowerCase('uk-UA')
          .includes(needle),
      );
    return this.page(branches, page, 30);
  }

  async resolve(selection: DeliverySelection): Promise<DeliverySnapshot> {
    const [postcode] = selection.branchId.split(':');
    // This documented postcode lookup returns office CITY_ID/REGION_ID and current lock/access flags.
    const offices = await this.call('get_postoffices_by_city_id', { postindex: postcode });
    const row = offices.find(
      (office) =>
        `${text(office.POSTINDEX)}:${text(office.ID)}` === selection.branchId &&
        this.active(office, selection.cityId),
    );
    if (!row) {
      throw invalidSelection();
    }
    const branch = this.branch(row);
    return {
      ...selection,
      cityName: required(row.CITY_UA),
      branchName: branch.name,
      address: branch.address,
      postcode: branch.postcode,
    };
  }

  private active(row: ProviderRecord, cityId: string): boolean {
    return (
      `${text(row.REGION_ID)}:${text(row.CITY_ID)}` === cityId &&
      text(row.LOCK_CODE) === '0' &&
      text(row.IS_SECURITY) === '0' &&
      text(row.ISVPZ) !== '0'
    );
  }

  private branch(row: ProviderRecord): BranchOption {
    const postcode = required(row.POSTINDEX);
    if (!/^\d{5}$/.test(postcode)) {
      throw unavailable();
    }
    return {
      id: `${postcode}:${required(row.ID)}`,
      name: required(row.PO_LONG),
      address: required(row.ADDRESS),
      postcode,
      kind: 'branch',
    };
  }

  private page<T>(items: T[], page: number, limit: number): DirectoryPage<T> {
    const offset = (page - 1) * limit;
    return { items: items.slice(offset, offset + limit), hasMore: offset + limit < items.length };
  }

  private async call(method: string, params: Record<string, string>): Promise<ProviderRecord[]> {
    if (!this.available) {
      throw unavailable();
    }
    const url = new URL(`https://www.ukrposhta.ua/address-classifier-ws/${method}`);
    url.search = new URLSearchParams(params).toString();
    const response = record(
      await this.http.request(url, {
        headers: { Authorization: `Bearer ${this.bearer}`, Accept: 'application/json' },
      }),
    );
    if (response.Entries === null || response.Entries === '') {
      return [];
    }
    const entries = record(response.Entries).Entry;
    if (entries === undefined) {
      throw unavailable();
    }
    if (entries === null || entries === '') {
      return [];
    }
    return rows(Array.isArray(entries) ? entries : [entries]);
  }
}
