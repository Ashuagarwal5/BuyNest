import { apiRequest } from '@/services/api/client';
import { asBoolean, asInteger, asNullableInteger, asNullableString, asObject, asString } from '@/services/api/parse';
import type { DeliveryArea } from '@/types/delivery';

/** The server's answer to "do you deliver here?" for a pincode (and the map pin, from Phase C2). */
export type DeliveryCheck = {
  serviceable: boolean;
  /** NOT_SERVED or OUTSIDE_RADIUS when not serviceable. */
  reason: string | null;
  /** Written for customers, when not serviceable. */
  message: string | null;
  area: DeliveryArea | null;
  /** The area delivers only within a distance of the shop and there is no pin: the shop calls to confirm. */
  pinRequired: boolean;
};

function parseCheck(value: unknown): DeliveryCheck {
  const data = asObject(value);
  const area = data.area === null || data.area === undefined ? null : asObject(data.area);
  return {
    serviceable: asBoolean(data.serviceable),
    reason: asNullableString(data.reason ?? null),
    message: asNullableString(data.message ?? null),
    area: area
      ? {
          id: asString(area.id),
          name: asString(area.name),
          deliveryCharge: asInteger(area.deliveryChargePaise),
          minimumOrder: asNullableInteger(area.minimumOrderPaise) ?? undefined,
          freeDeliveryThreshold: asNullableInteger(area.freeDeliveryThresholdPaise) ?? undefined,
        }
      : null,
    pinRequired: asBoolean(data.pinRequired),
  };
}

export function checkDelivery(pincode: string, pin: { latitude: number; longitude: number } | null, signal?: AbortSignal): Promise<DeliveryCheck> {
  const body = pin ? { pincode, latitude: pin.latitude, longitude: pin.longitude } : { pincode };
  return apiRequest('/delivery/check', { method: 'POST', body, signal, parse: parseCheck });
}
