import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { MinTouchTarget, Radius } from '@/constants/theme';
import { useNotifyMe } from '@/features/stock-alerts/use-notify-me';
import { useTheme } from '@/hooks/use-theme';

type NotifyCardButtonProps = { productId: string; productName: string };

/** The bell on a sold-out product card, where the add button would be. Nothing when the shop cannot send messages. */
export function NotifyCardButton({ productId, productName }: NotifyCardButtonProps) {
  const theme = useTheme();
  const { isAvailable, isWaiting, isBusy, toggle } = useNotifyMe(productId);
  if (!isAvailable) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isWaiting ? `Stop waiting for ${productName}` : `Tell me when ${productName} is back`}
      accessibilityState={{ selected: isWaiting, busy: isBusy, disabled: isBusy }}
      disabled={isBusy}
      onPress={toggle}
      hitSlop={4}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: isWaiting ? theme.primary : theme.surface,
          borderColor: isWaiting ? theme.primary : theme.border,
        },
        (pressed || isBusy) && styles.pressed,
      ]}>
      <Icon name="bell" size={20} color={isWaiting ? 'textOnPrimary' : 'primary'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: MinTouchTarget - 4,
    height: MinTouchTarget - 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
