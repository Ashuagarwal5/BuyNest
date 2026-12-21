import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type QuantitySelectorProps = {
  quantity: number;
  onIncrement: () => void;
  onDecrement: () => void;
  canIncrement?: boolean;
  canDecrement?: boolean;
  /** "−" removes the item (for example at its minimum order quantity): shows a bin and says so. */
  decrementRemoves?: boolean;
  size?: 'medium' | 'small' | 'compact';
};

const BUTTON_SIZE = { medium: 44, small: 36, compact: 30 } as const;

export function QuantitySelector({
  quantity,
  onIncrement,
  onDecrement,
  canIncrement = true,
  canDecrement = true,
  decrementRemoves = false,
  size = 'medium',
}: QuantitySelectorProps) {
  const theme = useTheme();
  const buttonSize = BUTTON_SIZE[size];

  const renderButton = (icon: IconName, label: string, onPress: () => void, enabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      // The small selector's 36 dp buttons grow to Android's 48 dp touch target this way.
      hitSlop={Spacing.two}
      style={({ pressed }) => [
        styles.button,
        { width: buttonSize, height: buttonSize },
        pressed && styles.pressed,
        !enabled && styles.disabled,
      ]}>
      <Icon name={icon} size={size === 'medium' ? 22 : 18} color="primary" />
    </Pressable>
  );

  return (
    <View style={[styles.container, { borderColor: theme.primary, backgroundColor: theme.primarySoft }]}>
      {decrementRemoves
        ? renderButton('delete', 'Remove from cart', onDecrement, canDecrement)
        : renderButton('remove', 'Decrease quantity', onDecrement, canDecrement)}
      <AppText
        variant={size === 'medium' ? 'bodyStrong' : 'captionStrong'}
        style={styles.quantity}
        accessibilityLabel={`Quantity ${quantity}`}>
        {quantity}
      </AppText>
      {renderButton('add', 'Increase quantity', onIncrement, canIncrement)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: Radius.medium,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantity: {
    minWidth: Spacing.three + 2,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  disabled: {
    opacity: 0.35,
  },
});
