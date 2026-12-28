import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { Radius, Spacing } from '@/constants/theme';
import type { ApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import type { DeliveryCheck } from '@/services/api/delivery-api';
import { formatCurrency } from '@/utils/money';

/**
 * Whether DoorKart delivers to the address typed so far, in plain words: the area and its charge, "not in our area
 * yet", or a note that the shop will call to confirm the address. Nothing until the pincode is complete.
 */
export function ServiceabilityNotice({
  check,
  chargeNote = 'the exact charge shows below',
}: {
  check: ApiData<DeliveryCheck | null>;
  /** Where the customer sees the exact charge. */
  chargeNote?: string;
}) {
  const theme = useTheme();
  if (check.status === 'success' && check.data === null) return null;

  const row = (icon: 'delivery' | 'info' | 'check', tone: 'success' | 'danger' | 'textSecondary', text: string, detail?: string) => (
    <View style={[styles.box, { borderColor: theme.border, backgroundColor: theme.surface }]} accessibilityLiveRegion="polite">
      <Icon name={icon} size={20} color={tone} />
      <View style={styles.text}>
        <AppText variant="captionStrong" color={tone === 'textSecondary' ? 'text' : tone}>
          {text}
        </AppText>
        {detail ? (
          <AppText variant="caption" color="textSecondary">
            {detail}
          </AppText>
        ) : null}
      </View>
    </View>
  );

  if (check.status === 'loading') return row('info', 'textSecondary', 'Checking delivery to this pincode…');
  if (check.status === 'error') return row('info', 'textSecondary', 'Could not check delivery just now', 'The shop checks the address again when you place the order.');
  const result = check.data;
  if (!result) return null;
  if (!result.serviceable || !result.area) {
    return row('info', 'danger', 'Not in our delivery area yet', result.message ?? 'Check the pincode, or call the shop.');
  }
  const charge = result.area.deliveryCharge === 0 ? 'free delivery' : `delivery ${formatCurrency(result.area.deliveryCharge)}`;
  return row(
    'check',
    'success',
    `We deliver here: ${result.area.name}`,
    result.pinRequired
      ? `Usually ${charge}. We deliver only near the shop here, so the shop will call you to confirm the address before your order goes ahead.`
      : `Usually ${charge}; ${chargeNote}.`
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
  text: { flex: 1, gap: Spacing.half },
});
