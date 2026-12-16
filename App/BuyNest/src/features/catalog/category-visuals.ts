/**
 * Icons for the known categories. Categories are dynamic, so anything not listed here
 * (for example a category added later by the admin) falls back to a generic icon until
 * category images are available.
 */

import type { IconName } from '@/components/ui/icon';
import type { ThemeColor } from '@/constants/theme';

const ICON_BY_SLUG: Record<string, IconName> = {
  stationery: 'stationery',
  'gift-items': 'gift',
  toys: 'toys',
  'sports-items': 'sports',
  'decoration-items': 'decoration',
};

const FALLBACK_ICON: IconName = 'categories';

export function getCategoryIcon(slug: string): IconName {
  return ICON_BY_SLUG[slug] ?? FALLBACK_ICON;
}

type Tone = { background: ThemeColor; foreground: ThemeColor };

const TONES: Tone[] = [
  { background: 'primarySoft', foreground: 'primary' },
  { background: 'accentSoft', foreground: 'accent' },
  { background: 'successSoft', foreground: 'success' },
  { background: 'dangerSoft', foreground: 'danger' },
];

/** A stable soft color pair per category, so tiles look varied but never change between visits. */
export function getCategoryTone(slug: string): Tone {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) % 997;
  }
  return TONES[hash % TONES.length];
}
