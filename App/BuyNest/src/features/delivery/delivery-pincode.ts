import type { SavedAddress } from '../addresses/address-types';

const PINCODE_PATTERN = /^[1-9]\d{5}$/;

export const isPincode = (text: string) => PINCODE_PATTERN.test(text.trim());

/** What is stored on the phone, or null when it is missing or not a pincode. */
export const parsePincode = (value: unknown): string | null =>
  typeof value === 'string' && isPincode(value) ? value.trim() : null;

/** Where Home shows delivery for: the pincode the customer typed, else their default saved address. */
export function deliveryPincode(
  typed: string | null,
  addresses: readonly Pick<SavedAddress, 'pincode' | 'isDefault'>[]
): string | null {
  return typed ?? parsePincode(addresses.find((address) => address.isDefault)?.pincode);
}
