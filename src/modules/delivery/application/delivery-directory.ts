import type {
  BranchOption,
  BranchQuery,
  CityOption,
  CityQuery,
  DeliveryOptions,
  DeliverySelection,
  DeliverySnapshot,
  DirectoryPage,
} from '../domain/delivery';

export interface DeliveryDirectory {
  options(): DeliveryOptions;
  cities(query: CityQuery): Promise<DirectoryPage<CityOption>>;
  branches(query: BranchQuery): Promise<DirectoryPage<BranchOption>>;
  resolve(selection: DeliverySelection): Promise<DeliverySnapshot>;
}
