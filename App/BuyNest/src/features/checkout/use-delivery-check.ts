import { useApiData } from '@/hooks/use-api-data';
import { checkDelivery, type DeliveryCheck } from '@/services/api/delivery-api';

import type { MapPin } from './checkout-details';

const PINCODE = /^[1-9]\d{5}$/;

/**
 * Asks the server whether DoorKart delivers to this pincode (and map pin, when the customer placed one), once the
 * customer has typed all six digits, and again whenever either changes. Null data while the pincode is incomplete.
 * The order is checked again when it is placed.
 */
export function useDeliveryCheck(pincode: string, pin: MapPin | null) {
  const complete = PINCODE.test(pincode.trim()) ? pincode.trim() : null;
  const point = pin ? { latitude: pin.latitude, longitude: pin.longitude } : null;
  return useApiData<DeliveryCheck | null>(`delivery-check:${complete ?? 'none'}:${point ? `${point.latitude},${point.longitude}` : 'no-pin'}`, (signal) =>
    complete ? checkDelivery(complete, point, signal) : Promise.resolve(null)
  );
}
