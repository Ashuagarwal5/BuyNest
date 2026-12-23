import { Alert, Linking } from 'react-native';

import { Strings } from '@/constants/strings';

/** Opens the dialer, WhatsApp or Maps, and says so when the phone has no app for it. */
export async function openLink(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert(Strings.common.cannotOpenTitle, Strings.common.cannotOpenMessage);
  }
}
