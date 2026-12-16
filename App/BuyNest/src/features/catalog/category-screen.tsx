import { Link, useLocalSearchParams } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { Screen } from '@/components/ui/screen';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { categoryPath, childrenOf } from '@/features/catalog/category-tree';
import { useTheme } from '@/hooks/use-theme';
import { ProductGrid } from '@/features/catalog/components/product-grid';
import { useApiData } from '@/hooks/use-api-data';
import { fetchCategories } from '@/services/api/catalog-api';

const SCREEN_EDGES = ['left', 'right'] as const;

export function CategoryScreen() {
  const theme = useTheme();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const result = useApiData(`category:${slug}`, (signal) => fetchCategories(signal));
  const category = result.status === 'success'
    ? result.data.find((item) => item.slug === slug)
    : undefined;

  const all = result.status === 'success' ? result.data : [];
  const trail = category ? categoryPath(all, category) : [];
  const subcategories = category ? childrenOf(all, category.id) : [];
  const trailLinks = trail.slice(0, -1);

  return (
    <Screen edges={SCREEN_EDGES}>
      <Tabs.Screen options={{ title: category?.name ?? 'Category' }} />
      {result.status === 'loading' ? (
        <LoadingState />
      ) : result.status === 'error' ? (
        <ErrorState error={result.error} onRetry={result.reload} />
      ) : !category ? (
        <EmptyState icon="categories" title="Category not found" message="This category is not available." />
      ) : (
        <>
        {trailLinks.length > 0 || subcategories.length > 0 ? (
          <View style={styles.nav}>
            {trailLinks.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trail}>
                {trailLinks.map((item) => (
                  <Link key={item.id} href={{ pathname: '/category/[slug]', params: { slug: item.slug } }} asChild>
                    <Pressable accessibilityRole="link" accessibilityLabel={`Back to ${item.name}`}>
                      <AppText variant="caption" color="primary">{item.name} ›</AppText>
                    </Pressable>
                  </Link>
                ))}
                <AppText variant="captionStrong">{category.name}</AppText>
              </ScrollView>
            ) : null}
            {subcategories.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {subcategories.map((item) => (
                  <Link key={item.id} href={{ pathname: '/category/[slug]', params: { slug: item.slug } }} asChild>
                    <Pressable
                      accessibilityRole="button"
                      style={[styles.chip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <AppText variant="captionStrong">{item.name}</AppText>
                    </Pressable>
                  </Link>
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : null}
        <ProductGrid
          key={slug}
          listKey={`category-products:${slug}`}
          filter={{ categorySlug: slug }}
          emptyTitle="No products yet"
          emptyMessage={`We are adding ${category.name} products soon.`}
        />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: { flexShrink: 0, paddingTop: Spacing.two },
  trail: { paddingHorizontal: Spacing.three, gap: Spacing.two, alignItems: 'center', paddingBottom: Spacing.one },
  chips: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: Spacing.two },
  chip: {
    minHeight: MinTouchTarget - 8,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
