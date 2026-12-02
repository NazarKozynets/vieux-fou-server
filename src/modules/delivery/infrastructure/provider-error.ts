import { BusinessError } from '../../../shared/domain/business-error';

export function unavailable(): BusinessError {
  return new BusinessError('unavailable', 'Delivery service is temporarily unavailable');
}

export function invalidSelection(): BusinessError {
  return new BusinessError(
    'validation',
    'Delivery branch is unavailable or does not belong to the selected city',
  );
}
