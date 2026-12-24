import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { MinTouchTarget, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import {
  DEFAULT_FILTERS,
  PRICE_PRESETS,
  type ProductFilterState,
  parseRupees,
  SORT_OPTIONS,
} from '@/features/catalog/product-filters';
import { useTheme } from '@/hooks/use-theme';
import { categoryPath, childrenOf } from '@/features/catalog/category-tree';
import type { Category } from '@/types/catalog';

type FilterSheetProps = {
  visible: boolean;
  /** What is applied now: the sheet starts from this each time it opens. */
  applied: ProductFilterState;
  categories: Category[];
  onApply: (next: ProductFilterState) => void;
  onClose: () => void;
};

/** A bottom sheet to sort the product list and narrow it down. Nothing changes until "Apply". */
export function FilterSheet({ visible, applied, categories, onApply, onClose }: FilterSheetProps) {
  const theme = useTheme();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close filters"
          style={styles.backdrop}
          onPress={onClose}
        />
        <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
          {/* Mounted only while open, so every opening starts from what is applied. */}
          {visible ? (
            <SheetContent
              applied={applied}
              categories={categories}
              onApply={onApply}
              onClose={onClose}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function SheetContent({
  applied,
  categories,
  onApply,
  onClose,
}: Omit<FilterSheetProps, 'visible'>) {
  const theme = useTheme();
  const [draft, setDraft] = useState<ProductFilterState>(applied);
  const [minText, setMinText] = useState(applied.minPrice === null ? '' : String(applied.minPrice));
  const [maxText, setMaxText] = useState(applied.maxPrice === null ? '' : String(applied.maxPrice));

  const min = parseRupees(minText);
  const max = parseRupees(maxText);
  const priceError =
    Number.isNaN(min) || Number.isNaN(max)
      ? 'Enter whole rupees, like 250.'
      : min !== null && max !== null && min > max
        ? 'The lowest price is above the highest.'
        : null;

  const set = <K extends keyof ProductFilterState>(key: K, value: ProductFilterState[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const setPrice = (nextMin: number | null, nextMax: number | null) => {
    setMinText(nextMin === null ? '' : String(nextMin));
    setMaxText(nextMax === null ? '' : String(nextMax));
  };

  const clearAll = () => {
    setDraft(DEFAULT_FILTERS);
    setPrice(null, null);
  };

  const apply = () => {
    if (priceError) {
      return;
    }
    onApply({ ...draft, minPrice: min, maxPrice: max });
    onClose();
  };

  const chip = (label: string, isSelected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: isSelected ? theme.primary : theme.surfaceMuted,
          borderColor: isSelected ? theme.primary : theme.surfaceMuted,
        },
      ]}>
      {isSelected ? <Icon name="check" size={14} color="textOnPrimary" /> : null}
      <AppText variant="captionStrong" color={isSelected ? 'textOnPrimary' : 'text'}>
        {label}
      </AppText>
    </Pressable>
  );

  const sectionTitle = (title: string, hint?: string) => (
    <View style={styles.sectionTitle}>
      <AppText variant="overline" color="textSecondary">
        {title}
      </AppText>
      {hint ? (
        <AppText variant="caption" color="primary">
          {hint}
        </AppText>
      ) : null}
    </View>
  );

  const selectedCategory = categories.find((category) => category.slug === draft.categorySlug);
  const path = selectedCategory ? categoryPath(categories, selectedCategory) : [];
  const categoryIds = new Set(categories.map((category) => category.id));
  const roots = categories.filter(
    (category) => category.parentId === null || !categoryIds.has(category.parentId),
  );
  // One row of chips per level along the chosen path, so a long list becomes a short drill-down.
  const categoryRows: { parent: Category | null; options: Category[]; chosen: Category | undefined }[] = [];
  for (let level = 0; level <= path.length; level += 1) {
    const parent = level === 0 ? null : path[level - 1];
    const options = parent === null ? roots : childrenOf(categories, parent.id);
    if (options.length > 0) {
      categoryRows.push({ parent, options, chosen: path[level] });
    }
  }

  const toggleRow = (
    label: string,
    hint: string,
    value: boolean,
    onChange: (next: boolean) => void,
  ) => (
    <View style={styles.toggleRow}>
      <View style={styles.toggleText}>
        <AppText variant="bodyStrong">{label}</AppText>
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: theme.primary, false: theme.border }}
        thumbColor="#FFFFFF"
      />
    </View>
  );

  return (
    <>
      <View style={styles.handleRow}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
      </View>
      <View style={styles.header}>
        <View>
          <AppText variant="heading" accessibilityRole="header">
            Sort and filter
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Find exactly what you need
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          hitSlop={Spacing.two}
          style={[styles.closeButton, { backgroundColor: theme.surfaceMuted }]}>
          <Icon name="close" size={22} color="textSecondary" />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          {sectionTitle('Sort by')}
          <View style={styles.chips}>
            {SORT_OPTIONS.map((option) =>
              chip(option.label, draft.sort === option.value, () => set('sort', option.value)),
            )}
          </View>
        </View>

        {categoryRows.length > 0 ? (
          <View style={styles.section}>
            {sectionTitle('Category')}
            {categoryRows.map((row) => (
              <View key={row.parent?.id ?? 'root'} style={styles.chips}>
                {chip(
                  row.parent ? `All ${row.parent.name}` : 'All',
                  row.chosen === undefined,
                  () => set('categorySlug', row.parent ? row.parent.slug : null),
                )}
                {row.options.map((category) =>
                  chip(category.name, row.chosen?.id === category.id, () =>
                    set('categorySlug', category.slug),
                  ),
                )}
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          {sectionTitle('Price range')}
          <View style={styles.chips}>
            {PRICE_PRESETS.map((preset) =>
              chip(preset.label, min === preset.min && max === preset.max, () =>
                setPrice(preset.min, preset.max),
              ),
            )}
          </View>
          <View style={styles.priceRow}>
            <PriceInput
              label="Lowest (₹)"
              value={minText}
              onChangeText={setMinText}
              hasError={priceError !== null}
            />
            <AppText color="textSecondary">to</AppText>
            <PriceInput
              label="Highest (₹)"
              value={maxText}
              onChangeText={setMaxText}
              hasError={priceError !== null}
            />
          </View>
          {priceError ? (
            <AppText variant="caption" color="danger" accessibilityRole="alert">
              {priceError}
            </AppText>
          ) : null}
        </View>

        <View style={styles.section}>
          {sectionTitle('Show only')}
          <View style={[styles.toggleCard, { backgroundColor: theme.surfaceMuted }]}>
          {toggleRow('New arrivals', 'Recently added products', draft.newArrivalsOnly, (next) =>
            set('newArrivalsOnly', next),
          )}
          {toggleRow('Our picks', 'Products we recommend', draft.popularOnly, (next) =>
            set('popularOnly', next),
          )}
          {toggleRow('In stock', 'Hide products that are sold out', draft.inStockOnly, (next) =>
            set('inStockOnly', next),
          )}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: theme.surface }, Shadows.floating]}>
        <View style={styles.footerButton}>
          <PrimaryButton title="Clear all" variant="secondary" onPress={clearAll} />
        </View>
        <View style={styles.footerButton}>
          <PrimaryButton title="Apply" disabled={priceError !== null} onPress={apply} />
        </View>
      </View>
    </>
  );
}

function PriceInput({
  label,
  value,
  onChangeText,
  hasError,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  hasError: boolean;
}) {
  const theme = useTheme();

  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={theme.textSecondary}
      value={value}
      onChangeText={(text) => onChangeText(text.replace(/[^\d]/g, '').slice(0, 7))}
      keyboardType="number-pad"
      style={[
        styles.priceInput,
        {
          color: theme.text,
          backgroundColor: theme.surfaceMuted,
          borderColor: hasError ? theme.danger : theme.surfaceMuted,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(8, 15, 32, 0.55)',
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: Radius.xlarge + 4,
    borderTopRightRadius: Radius.xlarge + 4,
    overflow: 'hidden',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: Spacing.two,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: Radius.pill,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  body: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionTitle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleCard: {
    borderRadius: Radius.large,
    paddingHorizontal: Spacing.three,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: MinTouchTarget - 8,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: Radius.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: Radius.pill,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    minHeight: MinTouchTarget - 6,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  priceInput: {
    minWidth: 0,
    flex: 1,
    minHeight: MinTouchTarget,
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    ...Typography.body,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    minHeight: MinTouchTarget,
  },
  toggleText: {
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  footerButton: {
    flex: 1,
  },
});
