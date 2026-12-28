import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { CategoryCard } from '@/features/catalog/components/category-card';
import { useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { fetchCategories } from '@/services/api/catalog-api';

type SearchSuggestionsProps = {
  recent: string[];
  onSearch: (term: string) => void;
  onClearRecent: () => void;
};

/** What the search screen shows before anything is typed: the last searches, and the categories to browse. */
export function SearchSuggestions({ recent, onSearch, onClearRecent }: SearchSuggestionsProps) {
  const theme = useTheme();
  const categories = useApiData('search-categories', fetchCategories);
  // A shortcut only: if the categories cannot be read, searching still works.
  const topLevel = categories.status === 'success' ? categories.data.filter((category) => category.parentId === null) : [];

  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
      {recent.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.heading}>
            <AppText variant="heading" accessibilityRole="header">
              Recent searches
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear recent searches"
              onPress={onClearRecent}
              hitSlop={Spacing.three}
              style={({ pressed }) => pressed && styles.pressed}>
              <AppText variant="captionStrong" color="primary">
                Clear
              </AppText>
            </Pressable>
          </View>
          <View style={styles.chips}>
            {recent.map((term) => (
              <Pressable
                key={term}
                accessibilityRole="button"
                accessibilityLabel={`Search for ${term}`}
                onPress={() => onSearch(term)}
                style={({ pressed }) => [
                  styles.chip,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <Icon name="search" size={16} color="textSecondary" />
                <AppText variant="captionStrong" numberOfLines={1} style={styles.chipText}>
                  {term}
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {topLevel.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="heading" accessibilityRole="header">
            Browse categories
          </AppText>
          <View style={styles.categories}>
            {topLevel.map((category) => (
              <CategoryCard key={category.id} category={category} variant="tile" />
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.three,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    minHeight: MinTouchTarget - 4,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  chipText: {
    flexShrink: 1,
  },
  categories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  pressed: {
    opacity: 0.6,
  },
});
