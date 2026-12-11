import { BusinessError } from '../../../shared/domain/business-error';

export const fulfillmentStatuses = [
  'new',
  'processing',
  'ready',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
] as const;
export type FulfillmentStatus = (typeof fulfillmentStatuses)[number];

export const trackingNumberPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/u;

export interface Fulfillment {
  status: FulfillmentStatus;
  trackingNumber: string | null;
}

const transitions: Record<FulfillmentStatus, readonly FulfillmentStatus[]> = {
  new: ['processing', 'cancelled'],
  processing: ['ready', 'cancelled'],
  ready: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export function updateFulfillment(
  current: Fulfillment,
  patch: Partial<Fulfillment>,
  canDispatch: boolean,
): Fulfillment {
  const { status = current.status, trackingNumber = current.trackingNumber } = patch;

  if (status !== current.status && !transitions[current.status].includes(status)) {
    throw new BusinessError('conflict', 'This fulfillment transition is not allowed');
  }
  if (trackingNumber !== null && !trackingNumberPattern.test(trackingNumber)) {
    throw new BusinessError('validation', 'Invalid tracking number');
  }
  if (
    trackingNumber !== current.trackingNumber &&
    (status === 'cancelled' || current.status === 'delivered' || current.status === 'returned')
  ) {
    throw new BusinessError('conflict', 'Tracking cannot be edited in this fulfillment state');
  }
  if (['shipped', 'delivered', 'returned'].includes(status) && !trackingNumber) {
    throw new BusinessError('conflict', 'A tracking number is required for shipment');
  }
  if (current.status !== 'shipped' && status === 'shipped' && !canDispatch) {
    throw new BusinessError('conflict', 'Shipment requires confirmed payment or cash on delivery');
  }

  return { status, trackingNumber };
}
