import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type PromoBannerProps = {
  title: string;
  subtitle: string;
  icon?: IconName;
  /** Small label above the title. */
  eyebrow?: string;
  ctaLabel?: string;
  onPress?: () => void;
  tone?: 'primary' | 'accent' | 'success';
};

/** The hero card on Home: deep brand color with soft layered shapes behind the message. */
export function PromoBanner({
  title,
  subtitle,
  icon = 'store',
  eyebrow,
  ctaLabel,
  onPress,
  tone = 'primary',
}: PromoBannerProps) {
  const theme = useTheme();
  const strong = { primary: theme.primaryStrong, accent: theme.accentStrong, success: theme.successStrong }[tone];
  const light = { primary: theme.primary, accent: theme.accent, success: theme.success }[tone];

  return (
    <View style={[styles.container, { backgroundColor: strong }, Shadows.raised]}>
      <View style={[styles.blob, styles.blobLarge, { backgroundColor: light }]} />
      <View style={[styles.blob, styles.blobSmall, { backgroundColor: tone === 'accent' ? theme.primary : theme.accent }]} />
      <Icon name={icon} size={88} color="textOnPrimary" style={styles.icon} />

      <View style={styles.text}>
        {eyebrow ? (
          <AppText variant="overline" color="textOnPrimary" style={styles.eyebrow}>
            {eyebrow}
          </AppText>
        ) : null}
        <AppText variant="heading" color="textOnPrimary" accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        <AppText variant="caption" color="textOnPrimary" numberOfLines={2} style={styles.subtitle}>
          {subtitle}
        </AppText>
        {ctaLabel && onPress ? (
          <Pressable
            accessibilityRole="button"
            onPress={onPress}
            style={({ pressed }) => [
              styles.cta,
              { backgroundColor: theme.surface },
              pressed && styles.pressed,
            ]}>
            <AppText variant="captionStrong" color="primary">
              {ctaLabel}
            </AppText>
            <Icon name="chevron" size={16} color="primary" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: Spacing.four - 4,
    paddingVertical: Spacing.four,
    borderRadius: Radius.xlarge,
    overflow: 'hidden',
  },
  blob: {
    position: 'absolute',
    borderRadius: Radius.pill,
  },
  blobLarge: {
    width: 220,
    height: 220,
    right: -70,
    top: -80,
    opacity: 0.55,
  },
  blobSmall: {
    width: 110,
    height: 110,
    right: 40,
    bottom: -60,
    opacity: 0.4,
  },
  icon: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    opacity: 0.22,
  },
  text: {
    gap: Spacing.two,
    paddingRight: Spacing.five,
    alignItems: 'flex-start',
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  eyebrow: {
    opacity: 0.8,
  },
  subtitle: {
    opacity: 0.88,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 40,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    borderRadius: Radius.pill,
    marginTop: Spacing.two,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
