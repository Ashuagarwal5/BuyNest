import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Tone = 'info' | 'warning' | 'danger';

const TONES: Record<Tone, { background: ThemeColor; text: ThemeColor; icon: IconName }> = {
  info: { background: 'primarySoft', text: 'text', icon: 'info' },
  warning: { background: 'accentSoft', text: 'text', icon: 'warning' },
  danger: { background: 'dangerSoft', text: 'danger', icon: 'warning' },
};

/** A coloured line the rider must not miss: no signal, a cash risk, a doubtful pin. */
export function Notice({ tone, icon, children }: { tone: Tone; icon?: IconName; children: string }) {
  const theme = useTheme();
  const colors = TONES[tone];

  return (
    <View accessible accessibilityRole="alert" accessibilityLabel={children} style={[styles.box, { backgroundColor: theme[colors.background] }]}>
      <Icon name={icon ?? colors.icon} size={20} color={tone === 'warning' ? 'accentStrong' : tone === 'info' ? 'primary' : 'danger'} />
      <AppText variant="bodyStrong" color={colors.text} style={styles.text}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
  },
  text: { flex: 1 },
});
