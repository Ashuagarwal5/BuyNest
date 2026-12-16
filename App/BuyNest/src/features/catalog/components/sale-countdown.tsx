import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRemaining } from '@/utils/sale';

type SaleCountdownProps = {
  remainingMs: number;
  /** "Sale ends in 07h 59m" on the product page, a shorter "Ends in …" on a card. */
  long?: boolean;
};

/** A small red pill that counts down to the end of a sale. */
export function SaleCountdown({ remainingMs, long = false }: SaleCountdownProps) {
  const theme = useTheme();
  const text = `${long ? 'Sale ends in' : 'Ends in'} ${formatRemaining(remainingMs)}`;
  return (
    <View style={[styles.pill, { backgroundColor: theme.danger }]} accessibilityRole="timer" accessibilityLabel={text}>
      <AppText variant="captionStrong" color="textOnPrimary">
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: Radius.small,
  },
});
