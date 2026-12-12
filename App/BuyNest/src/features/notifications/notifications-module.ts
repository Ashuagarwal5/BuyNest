import { isRunningInExpoGo } from 'expo';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';

type Module = typeof NotificationsModule;

let loaded: Module | null | undefined;

/**
 * `expo-notifications` needs native code. Android push does not work in Expo Go (its push
 * calls throw there), and development builds made before the library was added do not contain
 * it. Loading it lazily, and never in Expo Go, lets the app run everywhere; push is simply
 * unavailable (null) in those places.
 */
export function loadNotificationsModule(): Module | null {
  if (loaded === undefined) {
    // Only Android is supported; on web (and iOS for now) the module is never touched.
    if (Platform.OS !== 'android' || isRunningInExpoGo()) {
      loaded = null;
      return loaded;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('expo-notifications') as Module;
    } catch {
      loaded = null;
    }
  }
  return loaded;
}
