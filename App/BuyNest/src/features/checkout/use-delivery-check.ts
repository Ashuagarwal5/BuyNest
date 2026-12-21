import { useApiData } from '@/hooks/use-api-data';
import { checkDelivery, type DeliveryCheck } from '@/services/api/delivery-api';

const PINCODE = /^[1-9]\d{5}$/;

/**
 * Asks the server whether DoorKart delivers to this pincode, once the customer has typed all six digits, and again
 * whenever it changes. Null data while the pincode is incomplete. The order is checked again when it is placed.
 */
export function useDeliveryCheck(pincode: string) {
  const complete = PINCODE.test(pincode.trim()) ? pincode.trim() : null;
  return useApiData<DeliveryCheck | null>(`delivery-check:${complete ?? 'none'}`, (signal) =>
    complete ? checkDelivery(complete, signal) : Promise.resolve(null)
  );
}
