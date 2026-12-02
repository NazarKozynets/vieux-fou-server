import type {
  BranchOption,
  Carrier,
  CityOption,
  DeliverySelection,
  DeliverySnapshot,
  DirectoryPage,
} from '../domain/delivery';

export interface DeliveryProvider {
  readonly carrier: Carrier;
  readonly available: boolean;
  cities(q: string, page: number): Promise<DirectoryPage<CityOption>>;
  branches(cityId: string, q: string, page: number): Promise<DirectoryPage<BranchOption>>;
  resolve(selection: DeliverySelection): Promise<DeliverySnapshot>;
}
