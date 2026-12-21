import type { CheckoutDetails } from '../checkout/checkout-details';

/** What the phone's own lookup (expo-location's reverse geocode) may say about a spot: every part can be missing. */
export type GeocodedPlace = {
  name?: string | null;
  streetNumber?: string | null;
  street?: string | null;
  district?: string | null;
  city?: string | null;
  subregion?: string | null;
  region?: string | null;
  postalCode?: string | null;
};

const PINCODE = /^[1-9]\d{5}$/;
const clean = (text: string | null | undefined) => (text ?? '').trim().replace(/\s+/g, ' ');

/** The pincode the phone read for a spot, when it is a valid 6-digit one. */
export function geocodedPincode(place: GeocodedPlace | null): string | null {
  const pincode = clean(place?.postalCode).replace(/\s/g, '');
  return PINCODE.test(pincode) ? pincode : null;
}

/** Address fields suggested by the phone for a spot. Only the parts it knew; the customer checks them. */
export function suggestedFields(place: GeocodedPlace | null): Partial<Pick<CheckoutDetails, 'addressLine1' | 'addressLine2' | 'city' | 'state' | 'pincode'>> {
  if (!place) return {};
  const street = [clean(place.streetNumber), clean(place.street)].filter(Boolean).join(' ');
  const name = clean(place.name);
  // The name is often just the street number or the street again: keep it only when it adds something.
  const line1 = street || name;
  const line2 = clean(place.district);
  const city = clean(place.city) || clean(place.subregion);
  const fields: ReturnType<typeof suggestedFields> = {};
  if (line1) fields.addressLine1 = line1;
  if (line2 && line2 !== line1) fields.addressLine2 = line2;
  if (city) fields.city = city;
  if (clean(place.region)) fields.state = clean(place.region);
  const pincode = geocodedPincode(place);
  if (pincode) fields.pincode = pincode;
  return fields;
}

/**
 * The suggestion merged into what the customer has: only empty fields are filled, so nothing they typed is
 * replaced. A typed pincode that differs from the pin's is shown as a warning instead.
 */
export function fillEmptyFields(details: CheckoutDetails, suggestion: ReturnType<typeof suggestedFields>): Partial<CheckoutDetails> {
  const changes: Partial<CheckoutDetails> = {};
  for (const field of Object.keys(suggestion) as (keyof typeof suggestion)[]) {
    if (details[field].trim() === '') changes[field] = suggestion[field];
  }
  return changes;
}
