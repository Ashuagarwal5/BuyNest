import type { MapPin } from '@/features/checkout/checkout-details';

import type { MapPinPickerProps } from './map-pin-picker';

/** The web build has no map (react-native-maps is for phones): customers there type the address, as before. */
export const MAP_PIN_SUPPORTED = false;

export function MapPinPicker(_props: MapPinPickerProps) {
  return null;
}

export function MapPinPreview(_props: { pin: Pick<MapPin, 'latitude' | 'longitude'> }) {
  return null;
}
