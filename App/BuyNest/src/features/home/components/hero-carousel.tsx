import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { PromoBanner } from '@/features/home/components/promo-banner';
import { useTheme } from '@/hooks/use-theme';

type Slide = {
  key: string;
  tone: 'primary' | 'accent' | 'success';
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel?: string;
  icon: 'store' | 'gift' | 'cash';
  onPress?: () => void;
};

const GAP = Spacing.three - 4;

/** Swipeable hero cards that snap one at a time, with dots showing the position. */
export function HeroCarousel() {
  const router = useRouter();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);

  const itemWidth = Math.min(width, MaxContentWidth) - Spacing.three * 2;
  const step = itemWidth + GAP;

  const slides: Slide[] = [
    {
      key: 'delivery',
      tone: 'primary',
      eyebrow: 'Local delivery',
      title: 'Everything you need, delivered to your door.',
      subtitle: 'Stationery, gifts, toys, sports and decoration.',
      ctaLabel: 'Shop now',
      icon: 'store',
      onPress: () => router.navigate('/products'),
    },
    {
      key: 'new',
      tone: 'accent',
      eyebrow: 'Just in',
      title: 'Fresh arrivals, picked for you.',
      subtitle: 'See the newest products added to our shelves.',
      ctaLabel: 'See what is new',
      icon: 'gift',
      onPress: () => router.push({ pathname: '/collection/[kind]', params: { kind: 'new' } }),
    },
    {
      key: 'cod',
      tone: 'success',
      eyebrow: 'Easy payment',
      title: 'Pay only when it arrives.',
      subtitle: 'Cash on Delivery on every order. No advance payment.',
      icon: 'cash',
    },
  ];

  const onEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / step));
  };

  return (
    <View style={styles.container}>
      <FlatList
        horizontal
        data={slides}
        keyExtractor={(slide) => slide.key}
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        onMomentumScrollEnd={onEnd}
        contentContainerStyle={styles.list}
        // Room for the banner shadow, which the horizontal list would otherwise clip.
        style={styles.listClip}
        renderItem={({ item }) => (
          <View style={{ width: itemWidth }}>
            <PromoBanner
              tone={item.tone}
              eyebrow={item.eyebrow}
              title={item.title}
              subtitle={item.subtitle}
              icon={item.icon}
              ctaLabel={item.ctaLabel}
              onPress={item.onPress}
            />
          </View>
        )}
      />
      <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {slides.map((slide, position) => (
          <View
            key={slide.key}
            style={[
              styles.dot,
              {
                width: position === index ? 20 : 6,
                backgroundColor: position === index ? theme.primary : theme.border,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two + 2,
  },
  listClip: {
    overflow: 'visible',
  },
  list: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three + 4,
    gap: GAP,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    height: 6,
    borderRadius: Radius.pill,
  },
});
