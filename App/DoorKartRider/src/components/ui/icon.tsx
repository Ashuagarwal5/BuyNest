import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { StyleProp, ViewStyle } from 'react-native';

import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type PlatformSymbol = Exclude<SymbolViewProps['name'], string>;
type IosSymbol = NonNullable<PlatformSymbol['ios']>;
type MaterialSymbol = NonNullable<PlatformSymbol['android']>;

/** SF Symbol on iOS, Material Symbol on Android. */
function symbol(ios: IosSymbol, material: MaterialSymbol): PlatformSymbol {
  return { ios, android: material, web: material };
}

const ICONS = {
  today: symbol('calendar', 'today'),
  cash: symbol('banknote.fill', 'payments'),
  account: symbol('person.fill', 'person'),
  delivery: symbol('shippingbox.fill', 'local_shipping'),
  pickup: symbol('arrow.uturn.backward', 'assignment_return'),
  history: symbol('clock.arrow.circlepath', 'history'),
  chevron: symbol('chevron.right', 'chevron_right'),
  previous: symbol('chevron.left', 'chevron_left'),
  call: symbol('phone.fill', 'call'),
  chat: symbol('message.fill', 'chat'),
  navigate: symbol('location.fill', 'navigation'),
  map: symbol('map.fill', 'map'),
  store: symbol('bag.fill', 'storefront'),
  note: symbol('note.text', 'sticky_note_2'),
  warning: symbol('exclamationmark.triangle.fill', 'warning'),
  info: symbol('info.circle', 'info'),
  clock: symbol('clock', 'schedule'),
  offline: symbol('wifi.slash', 'wifi_off'),
  success: symbol('checkmark.circle.fill', 'check_circle'),
  check: symbol('checkmark', 'check'),
} as const satisfies Record<string, PlatformSymbol>;

export type IconName = keyof typeof ICONS;

type IconProps = {
  name: IconName;
  size?: number;
  color?: ThemeColor;
  style?: StyleProp<ViewStyle>;
};

export function Icon({ name, size = 24, color = 'text', style }: IconProps) {
  const theme = useTheme();

  return <SymbolView name={ICONS[name]} size={size} tintColor={theme[color]} style={style} />;
}
