export const carriers = ['nova_poshta', 'ukrposhta'] as const;
export type Carrier = (typeof carriers)[number];

export interface DeliverySelection {
  country: 'UA';
  carrier: Carrier;
  cityId: string;
  branchId: string;
}

export interface DeliverySnapshot extends DeliverySelection {
  cityName: string;
  branchName: string;
  address: string;
  postcode?: string;
}

export interface CityOption {
  id: string;
  name: string;
  region: string;
}

export interface BranchOption {
  id: string;
  name: string;
  address: string;
  postcode?: string;
  kind: 'branch' | 'locker';
}

export interface DirectoryPage<T> {
  items: T[];
  hasMore: boolean;
}

export interface DeliveryOptions {
  country: 'UA';
  carriers: Array<{ id: Carrier; available: boolean }>;
}

export interface CityQuery {
  carrier: Carrier;
  q: string;
  page: number;
}

export interface BranchQuery extends CityQuery {
  cityId: string;
}
