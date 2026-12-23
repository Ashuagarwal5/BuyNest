/** Addresses in words, and the links that open the phone's own dialer, WhatsApp and Google Maps. */

/** Landmarks that already say where they are: "Near City Hospital", "Opposite the post office". */
const PLACED_LANDMARK = /^(near|opp|opposite|behind|beside|besides|next to|in front of|close to|above|below)\b/i;

/**
 * The landmark in words, or null when there is none. "Near" is added only to a bare name: customers often type it
 * themselves, and the customer app saves a shop tapped on the map as "Near <shop>". Same rule as the admin panel.
 */
export function landmarkText(landmark: string | null): string | null {
  const text = (landmark ?? '').trim();
  if (text === '') return null;
  return PLACED_LANDMARK.test(text) ? text : `Near ${text}`;
}

type Address = {
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  area: string;
  city: string;
  pincode: string;
};

/** The address one part per line, without empty lines. */
export function addressLines(address: Address): string[] {
  return [address.addressLine1, address.addressLine2, landmarkText(address.landmark), address.area, `${address.city} - ${address.pincode}`]
    .filter((line): line is string => typeof line === 'string' && line.trim() !== '');
}

/**
 * Google Maps: directions to the customer's pin when they placed one, otherwise a search for the typed address. The
 * pin is customer-given and can be wrong, so screens always show the address beside it.
 */
export function mapsLink(place: Address & { latitude: number | null; longitude: number | null }): { kind: 'navigate' | 'search'; url: string } {
  if (place.latitude !== null && place.longitude !== null) {
    return { kind: 'navigate', url: `https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}` };
  }
  const query = encodeURIComponent(`${place.addressLine1}, ${place.area}, ${place.city} ${place.pincode}`);
  return { kind: 'search', url: `https://www.google.com/maps/search/?api=1&query=${query}` };
}

/** Keeps the digits and a leading plus, which is all a dialer needs. */
export const phoneLink = (number: string): string => `tel:${number.trim().startsWith('+') ? '+' : ''}${number.replace(/\D/g, '')}`;

/** WhatsApp needs the country code: India's 91 is added to a 10-digit number. */
export function whatsAppLink(number: string): string {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}
