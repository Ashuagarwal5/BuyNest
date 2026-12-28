import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useDeliveryCheck } from '@/features/checkout/use-delivery-check';
import { useDeliveryPincode } from '@/features/delivery/delivery-pincode-context';
import { useTheme } from '@/hooks/use-theme';

/** The customer's pincode at the top of Home. Tapping it opens the screen that checks delivery there. */
export function DeliverToButton() {
  const theme = useTheme();
  const router = useRouter();
  const { pincode } = useDeliveryPincode();
  const check = useDeliveryCheck(pincode ?? '', null);
  // Only the server's clear "no" changes the words; while it loads or fails, nothing is claimed.
  const isNotServed = check.status === 'success' && check.data?.serviceable === false;

  const label = isNotServed ? 'No delivery yet' : 'Deliver to';
  const value = pincode ?? 'Enter pincode';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={pincode ? `${label}, pincode ${pincode}` : 'Enter your pincode to check delivery'}
      accessibilityHint={pincode ? 'Changes the pincode' : undefined}
      onPress={() => router.push('/delivery-pincode')}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: isNotServed ? theme.dangerSoft : theme.primarySoft },
        pressed && styles.pressed,
      ]}>
      <Icon name="location" size={18} color={isNotServed ? 'danger' : 'primary'} />
      <View>
        <AppText variant="overline" color="textSecondary" style={styles.label}>
          {label}
        </AppText>
        <AppText variant="captionStrong" color={isNotServed ? 'danger' : 'primary'}>
          {value}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MinTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
  },
  label: {
    fontSize: 10,
    lineHeight: 12,
  },
  pressed: {
    opacity: 0.7,
  },
});
