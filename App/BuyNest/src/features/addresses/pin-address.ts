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
  country?: string | null;
  /** Android only: the whole address line, which can name a road the street fields leave out. */
  formattedAddress?: string | null;
};

const PINCODE = /^[1-9]\d{5}$/;
const clean = (text: string | null | undefined) => (text ?? '').trim().replace(/\s+/g, ' ');
/** Google "plus codes" such as V5Q4+6H, which phones sometimes give as a place name: not useful to customers. */
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}\b/i;
/**
 * The phone's name for a spot, when it names a building or place. For a spot it knows little about, the phone puts an
 * area, town or district there instead ("Phulera" for a spot in Sambhar): that is not a name, so it is dropped.
 */
const placeName = (place: GeocodedPlace) => {
  const name = clean(place.name);
  if (!name || PLUS_CODE.test(name) || /^\d+$/.test(name)) return '';
  const areas = [place.district, place.city, place.subregion, place.region, place.country, place.postalCode].map(clean).filter(Boolean);
  return areas.some((area) => area.toLowerCase() === name.toLowerCase()) ? '' : name;
};

/** The pincode the phone read for a spot, when it is a valid 6-digit one. */
export function geocodedPincode(place: GeocodedPlace | null): string | null {
  const pincode = clean(place?.postalCode).replace(/\s/g, '');
  return PINCODE.test(pincode) ? pincode : null;
}

/** The same text with case and spacing ignored, for comparing parts of an address. */
const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * A road or building from the phone's full address line, when the street fields are empty (common in India): the
 * first part that is not a plus code, a number, the area, town, state, country or a part holding the pincode.
 */
function roadFromAddressLine(place: GeocodedPlace): string {
  const known = [place.district, place.city, place.subregion, place.region, place.country, 'India'].map(clean).filter(Boolean);
  for (const raw of clean(place.formattedAddress).split(',')) {
    const part = clean(clean(raw).replace(PLUS_CODE, ''));
    if (part === '' || /^\d+$/.test(part) || /\b[1-9]\d{5}\b/.test(part)) continue;
    if (known.some((name) => sameText(name, part))) continue;
    return part;
  }
  return '';
}

/**
 * What the phone's lookup says about a spot, read carefully. In small towns it often knows only the town and
 * pincode (`exact` false), and its area name (Android's "sub-locality") can be a different place altogether, such as
 * the tehsil ("Phulera" for a spot in Sambhar): so the area is never used, and the customer types their colony.
 */
function readPlace(place: GeocodedPlace) {
  const street = [clean(place.streetNumber), clean(place.street)].filter(Boolean).join(' ');
  // The name is often just the street number, the street again or a plus code: used only when there is no street.
  const line1 = street || placeName(place) || roadFromAddressLine(place);
  return {
    exact: line1 !== '',
    line1,
    city: clean(place.city) || clean(place.subregion),
    region: clean(place.region),
    pincode: geocodedPincode(place),
  };
}

/** Address fields suggested by the phone for a spot. Only the parts it knew; the customer checks them. */
export function suggestedFields(place: GeocodedPlace | null): Partial<Pick<CheckoutDetails, 'addressLine1' | 'addressLine2' | 'landmark' | 'city' | 'state' | 'pincode'>> {
  if (!place) return {};
  const read = readPlace(place);
  const fields: ReturnType<typeof suggestedFields> = {};
  if (read.line1) fields.addressLine1 = read.line1;
  if (read.city) fields.city = read.city;
  if (read.region) fields.state = read.region;
  if (read.pincode) fields.pincode = read.pincode;
  return fields;
}

/** The address fields a pin can fill in. */
export type PinFields = ReturnType<typeof suggestedFields>;
const PIN_FIELDS = ['addressLine1', 'addressLine2', 'landmark', 'city', 'state', 'pincode'] as const;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What a newly placed pin does to the address:
 * - `changes`: fields that are empty, or still hold what the previous pin filled in (`autoFilled`), take the new
 *   pin's value (or are cleared when the new pin has none), so moving the pin never leaves the old place behind;
 * - `filled`: what the pin put in, to recognise those fields next time;
 * - `conflicts`: fields the customer typed themselves that say something else: only replaced if they agree.
 */
export function mergePinFields(
  details: CheckoutDetails,
  suggestion: PinFields,
  autoFilled: PinFields
): { changes: Partial<CheckoutDetails>; filled: PinFields; conflicts: PinFields } {
  const changes: Partial<CheckoutDetails> = {};
  const filled: PinFields = {};
  const conflicts: PinFields = {};
  for (const field of PIN_FIELDS) {
    const current = details[field];
    const next = suggestion[field] ?? '';
    const previous = autoFilled[field];
    if (current.trim() === '' || (previous !== undefined && same(current, previous))) {
      if (current !== next) changes[field] = next;
      if (next) filled[field] = next;
    } else if (next && !same(current, next)) {
      conflicts[field] = next;
    }
  }
  return { changes, filled, conflicts };
}

/**
 * The spot in words for the picker and the pinned card: a first line (street or building, or just the town when the
 * phone knows no more) and the rest, each part once. `approximate` when only the town is known: the customer then
 * types their house and street. Null when the phone knew nothing useful.
 */
export function describePlace(place: GeocodedPlace | null): { title: string; detail: string; approximate: boolean } | null {
  if (!place) return null;
  const read = readPlace(place);
  const parts = [read.line1, read.city, read.region, read.pincode ?? '']
    .filter((part, index, all) => part !== '' && all.findIndex((other) => sameText(other, part)) === index);
  if (parts.length === 0) return null;
  const [title = '', ...rest] = parts;
  return { title, detail: rest.join(', '), approximate: !read.exact };
}

/**
 * A shop or place the customer tapped on the map, as the map names it: the first line only (Google adds the name in
 * Hindi on a second line), at most 80 characters.
 */
export function shopName(raw: string): string {
  return (raw.split('\n').map(clean).find((line) => line !== '') ?? '').slice(0, 80);
}

/** The Landmark field for a tapped shop: "Near The Pizzeria" (empty when it has no name). */
export function landmarkFor(raw: string): string {
  const shop = shopName(raw);
  if (!shop) return '';
  return /^near\b/i.test(shop) ? shop : `Near ${shop}`;
}

/** Metres between two points on the map, to tell whether the pin is still at the shop the customer tapped. */
export function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
