/**
 * DoorKart Rider design tokens, the same as the customer app. Components should read colors through `useTheme()` and use the
 * spacing / radius / typography scales below instead of hardcoding values.
 */

import { Platform, type TextStyle } from 'react-native';

export const Colors = {
  light: {
    text: '#0B1220',
    textSecondary: '#586175',
    textOnPrimary: '#FFFFFF',
    background: '#F6F7FB',
    surface: '#FFFFFF',
    surfaceMuted: '#EEF1F7',
    border: '#E4E8F1',
    primary: '#0F4CC2',
    primaryStrong: '#0A3592',
    primarySoft: '#E5EDFC',
    accent: '#E8590C',
    accentStrong: '#B84308',
    accentSoft: '#FFF0E5',
    success: '#15803D',
    successStrong: '#0F6B33',
    successSoft: '#DCF5E4',
    danger: '#C0262D',
    dangerSoft: '#FDE8E8',
  },
  dark: {
    text: '#EEF3FC',
    textSecondary: '#A3B0C9',
    textOnPrimary: '#06142E',
    background: '#0A0F1D',
    surface: '#121A2E',
    surfaceMuted: '#1A2440',
    border: '#243153',
    primary: '#6CAEFF',
    primaryStrong: '#3F86E8',
    primarySoft: '#14294F',
    accent: '#FB923C',
    accentStrong: '#F97316',
    accentSoft: '#3A230C',
    success: '#4ADE80',
    successStrong: '#22C55E',
    successSoft: '#12301F',
    danger: '#F87171',
    dangerSoft: '#3A1717',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    mono: 'monospace',
  },
});

export const Typography = {
  display: { fontFamily: Fonts.sans, fontSize: 30, lineHeight: 36, fontWeight: 800, letterSpacing: -0.6 },
  title: { fontFamily: Fonts.sans, fontSize: 26, lineHeight: 32, fontWeight: 800, letterSpacing: -0.5 },
  heading: { fontFamily: Fonts.sans, fontSize: 19, lineHeight: 25, fontWeight: 700, letterSpacing: -0.2 },
  body: { fontFamily: Fonts.sans, fontSize: 16, lineHeight: 24, fontWeight: 400 },
  // 700, not 600: many Android phones draw 600 like normal text, and riders read this outdoors.
  bodyStrong: { fontFamily: Fonts.sans, fontSize: 16, lineHeight: 24, fontWeight: 700 },
  caption: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, fontWeight: 400 },
  captionStrong: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, fontWeight: 700 },
  overline: { fontFamily: Fonts.sans, fontSize: 11, lineHeight: 14, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase' },
} as const satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof Typography;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  small: 10,
  medium: 14,
  large: 20,
  xlarge: 28,
  pill: 999,
} as const;

/** Soft, layered shadows. Dark mode relies on borders, since shadows barely show there. */
export const Shadows = {
  card: { boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04), 0 6px 18px rgba(16, 24, 40, 0.07)' },
  raised: { boxShadow: '0 2px 4px rgba(16, 24, 40, 0.05), 0 12px 28px rgba(16, 24, 40, 0.10)' },
  button: { boxShadow: '0 4px 12px rgba(15, 76, 194, 0.28)' },
  floating: { boxShadow: '0 -2px 6px rgba(16, 24, 40, 0.04), 0 -10px 30px rgba(16, 24, 40, 0.08)' },
} as const;

/** Shared motion timings (ms), so every transition shares one rhythm. */
export const Motion = { fast: 120, base: 200, slow: 320 } as const;

/** Smallest comfortable touch target, in density-independent pixels. */
export const MinTouchTarget = 48;
/** Main buttons are taller: riders use the app outdoors, with one hand. */
export const ButtonHeight = 56;
export const MaxContentWidth = 800;
