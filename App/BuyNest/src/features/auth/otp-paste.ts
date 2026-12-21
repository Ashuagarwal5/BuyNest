import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { extractOtp, NO_CODE_FOUND, type PastedCode } from '@/features/auth/otp-code';

/**
 * True when this build of the app can read the clipboard. Builds made before expo-clipboard was added have no
 * native part for it, and loading the package there would crash, so the Paste button is hidden instead.
 */
export function canReadClipboard(): boolean {
  return Platform.OS === 'web' || requireOptionalNativeModule('ExpoClipboard') !== null;
}

/** Reads the clipboard once, only when the customer taps Paste. Never called in the background. */
export async function readCodeFromClipboard(): Promise<PastedCode> {
  if (!canReadClipboard()) return { error: NO_CODE_FOUND };
  const Clipboard = await import('expo-clipboard');
  return extractOtp(await Clipboard.getStringAsync());
}
