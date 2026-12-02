import type { DeliveryDirectory } from './delivery-directory';
import type { DeliverySelection, DeliverySnapshot } from '../domain/delivery';
import { validateSelection } from '../domain/validation';

export class ResolveDeliveryUseCase {
  constructor(private readonly directory: DeliveryDirectory) {}

  async execute(selection: DeliverySelection): Promise<DeliverySnapshot> {
    validateSelection(selection);
    return this.directory.resolve(selection);
  }
}
