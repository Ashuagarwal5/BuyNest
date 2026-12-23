import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Spacing, type ThemeColor } from '@/constants/theme';

/** A label and its value on one line; they wrap when the text is large. */
export function ValueRow({ label, value, strong = false, color = 'text' }: { label: string; value: string; strong?: boolean; color?: ThemeColor }) {
  return (
    <View accessible style={styles.row}>
      <AppText color={strong ? 'text' : 'textSecondary'} variant={strong ? 'bodyStrong' : 'body'}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" color={color} style={styles.value}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: Spacing.three,
  },
  value: { flexShrink: 1, textAlign: 'right' },
});
