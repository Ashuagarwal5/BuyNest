/**
 * Plain rules for the sign-in code field and the Paste button. No React Native or Expo imports, so they can be
 * tested on their own.
 */

/** Sign-in codes are six digits (the backend accepts exactly six). */
export const OTP_LENGTH = 6;

export type PastedCode = { code: string } | { error: string };

export const NO_CODE_FOUND = 'No code found in what you copied. Copy the 6-digit code from the email.';
export const UNCLEAR_CODE = 'Couldn’t find one clear code. Copy only the 6-digit code.';

/**
 * Picks the sign-in code out of copied text, or explains why it can't.
 *
 * - Digits may be split by one space or a dash: "482913", "482 913", "482-913", or inside a sentence such as
 *   "Your code is 482913." Line breaks, tabs and other characters end a number.
 * - Refused as unclear: two different 6-digit numbers, or any longer number (a phone number or a date), which is
 *   never cut down to six digits. Shorter numbers (such as "10 minutes") are ignored.
 */
export function extractOtp(text: string): PastedCode {
  const runs = text.match(/\d(?:[ \u00A0\u2009\u202F\-\u2010\u2011\u2013]?\d)*/g) ?? [];
  const numbers = runs.map((run) => run.replace(/\D/g, ''));
  if (numbers.some((digits) => digits.length > OTP_LENGTH)) return { error: UNCLEAR_CODE };
  const codes = [...new Set(numbers.filter((digits) => digits.length === OTP_LENGTH))];
  if (codes.length === 0) return { error: NO_CODE_FOUND };
  if (codes.length > 1) return { error: UNCLEAR_CODE };
  return { code: codes[0] as string };
}

/**
 * What the code field holds after its text changes. Typing adds one character at a time; more at once is a paste
 * or the phone's autofill, and then the one clear code is taken from what was added.
 */
export function nextOtpValue(previous: string, text: string): { digits: string } | { error: string } {
  if (text.length - previous.length <= 1) return { digits: text.replace(/\D/g, '').slice(0, OTP_LENGTH) };
  // The caret stays at the end, so a paste lands after the digits already typed: read only what was added.
  const pasted = extractOtp(previous && text.startsWith(previous) ? text.slice(previous.length) : text);
  return 'code' in pasted ? { digits: pasted.code } : pasted;
}
