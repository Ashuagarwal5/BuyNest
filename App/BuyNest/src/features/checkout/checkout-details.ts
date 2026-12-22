/** What the customer fills in at checkout, plus the rules for whether it is acceptable. */

/**
 * Where the customer put the pin on the map: optional, and customer-given. `pincode` is the one the phone read for
 * that spot, when it could (null otherwise): only used to warn when it differs from the typed pincode.
 */
export type MapPin = {
  latitude: number;
  longitude: number;
  pincode: string | null;
  /** The spot in words, as the phone described it ("Ajmer Road, Sambhar"): shown on the pinned card only. */
  label?: string | null;
};

export type CheckoutDetails = {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  pincode: string;
  /** Optional. */
  state: string;
  /** Optional: shown to the rider and the shop ("Ring twice, blue gate"). */
  deliveryInstructions: string;
  /**
   * The area the server found for this address (from a saved address or the delivery check). Customers no longer
   * pick it; the server decides again when the order is placed.
   */
  deliveryAreaId: string | null;
  /** The map pin, when the customer placed one. */
  pin: MapPin | null;
};

export type CheckoutField = keyof CheckoutDetails;

export type CheckoutErrors = Partial<Record<CheckoutField, string>>;

export const emptyCheckoutDetails: CheckoutDetails = {
  fullName: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  landmark: '',
  city: '',
  pincode: '',
  state: '',
  deliveryInstructions: '',
  deliveryAreaId: null,
  pin: null,
};

const MOBILE_PATTERN = /^[6-9]\d{9}$/;
const PINCODE_PATTERN = /^[1-9]\d{5}$/;

/**
 * Returns the 10-digit Indian mobile number, or null if the input is not one.
 * Accepts spaces, dashes and a leading +91, 91 or 0.
 */
export function normalizeMobileNumber(input: string): string | null {
  let digits = input.replace(/[\s()-]/g, '');
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return MOBILE_PATTERN.test(digits) ? digits : null;
}

/** The details the customer typed. Whether DoorKart delivers there is the server's answer (the delivery check). */
export function validateCheckoutDetails(details: CheckoutDetails): CheckoutErrors {
  const errors: CheckoutErrors = {};

  if (details.fullName.trim().length < 2) {
    errors.fullName = 'Enter your full name';
  }

  if (details.phone.trim() === '') {
    errors.phone = 'Enter your mobile number';
  } else if (normalizeMobileNumber(details.phone) === null) {
    errors.phone = 'Enter a valid 10-digit mobile number';
  }

  if (details.addressLine1.trim() === '') {
    errors.addressLine1 = 'Enter your house number and street';
  }

  if (details.city.trim() === '') {
    errors.city = 'Enter your city';
  }

  if (details.pincode.trim() === '') {
    errors.pincode = 'Enter your pincode';
  } else if (!PINCODE_PATTERN.test(details.pincode.trim())) {
    errors.pincode = 'Pincode must be 6 digits';
  }

  if (details.state.length > 100) {
    errors.state = 'Keep the state under 100 characters';
  }
  if (details.deliveryInstructions.length > 200) {
    errors.deliveryInstructions = 'Keep delivery instructions under 200 characters';
  }

  return errors;
}

/** Six decimal places (about 10 cm), as the server stores them. */
export const roundCoordinate = (value: number) => Math.round(value * 1e6) / 1e6;

/** A saved pin, or null when there is none or it is not a valid point (older saves have none). */
export function parseMapPin(value: unknown): MapPin | null {
  if (typeof value !== 'object' || value === null) return null;
  const { latitude, longitude, pincode, label } = value as Record<string, unknown>;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return {
    latitude,
    longitude,
    pincode: typeof pincode === 'string' && PINCODE_PATTERN.test(pincode) ? pincode : null,
    // Only pins placed since the label existed have one.
    ...(typeof label === 'string' && label.trim() !== '' ? { label: label.trim().slice(0, 200) } : {}),
  };
}

/** The pincode the phone read from the pin, when it differs from the typed one (null when they agree or it is unknown). */
export function pinPincodeMismatch(details: Pick<CheckoutDetails, 'pincode' | 'pin'>): string | null {
  const read = details.pin?.pincode ?? null;
  return read !== null && PINCODE_PATTERN.test(details.pincode.trim()) && read !== details.pincode.trim() ? read : null;
}

/** The pin as the server takes it with an address or an order: nothing when there is no pin. */
export function pinFields(pin: MapPin | null): { latitude?: number; longitude?: number; pinPincode?: string } {
  if (!pin) return {};
  return { latitude: pin.latitude, longitude: pin.longitude, ...(pin.pincode ? { pinPincode: pin.pincode } : {}) };
}

export function hasErrors(errors: CheckoutErrors): boolean {
  return Object.keys(errors).length > 0;
}
