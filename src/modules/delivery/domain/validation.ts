import { BusinessError } from '../../../shared/domain/business-error';
import { carriers, type Carrier, type DeliverySelection } from './delivery';

const novaId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ukrCityId = /^[1-9]\d{0,9}:[1-9]\d{0,9}$/;
const ukrBranchId = /^\d{5}:[1-9]\d{0,9}$/;

export function validateCarrier(carrier: string): asserts carrier is Carrier {
  if (!carriers.includes(carrier as Carrier)) {
    throw new BusinessError('validation', 'Unsupported delivery carrier');
  }
}

export function validateCityId(carrier: Carrier, cityId: string): void {
  if (
    typeof cityId !== 'string' ||
    !(carrier === 'nova_poshta' ? novaId : ukrCityId).test(cityId)
  ) {
    throw new BusinessError('validation', 'Invalid delivery city');
  }
}

export function validateSelection(selection: DeliverySelection): void {
  validateCarrier(selection.carrier);
  validateCityId(selection.carrier, selection.cityId);

  if (
    selection.country !== 'UA' ||
    typeof selection.branchId !== 'string' ||
    !(selection.carrier === 'nova_poshta' ? novaId : ukrBranchId).test(selection.branchId)
  ) {
    throw new BusinessError('validation', 'Invalid delivery selection');
  }
}

export function validateSearch(q: string, page: number, minimumLength: number): void {
  if (
    typeof q !== 'string' ||
    q.length < minimumLength ||
    q.length > 100 ||
    /\p{Cc}/u.test(q) ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 100
  ) {
    throw new BusinessError('validation', 'Invalid delivery search');
  }
}
