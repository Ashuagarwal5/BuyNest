import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Spacing } from '@/constants/theme';
import type { ProductPolicy } from '@/types/catalog';
import { formatCurrency } from '@/utils/money';

/** The short lines shown under a product's price: delivery, returns and open-box delivery. Nothing for older servers. */
export function describePolicy(policy: ProductPolicy | undefined): { icon: IconName; text: string }[] {
  if (!policy) return [];
  const rows: { icon: IconName; text: string }[] = [];
  if (policy.deliveryMode === 'FREE') rows.push({ icon: 'delivery', text: 'Free delivery' });
  else if (policy.deliveryMode === 'CUSTOM' && policy.deliveryCharge !== undefined) {
    rows.push({ icon: 'delivery', text: `Delivery ${formatCurrency(policy.deliveryCharge)} (once per order)` });
  } else rows.push({ icon: 'delivery', text: 'Delivery charge calculated at checkout' });
  rows.push(
    policy.returnable && policy.returnDays !== undefined
      ? { icon: 'check', text: `${policy.returnDays}-day return` }
      : { icon: 'info', text: 'Non-returnable. Damaged or wrong items can still be reported to the shop.' }
  );
  if (policy.replaceDays !== undefined) rows.push({ icon: 'check', text: `${policy.replaceDays}-day replacement if it is faulty` });
  if (policy.openBox) rows.push({ icon: 'openBox', text: 'Open-box delivery: look at it at the door before you accept it' });
  return rows;
}

export function ProductPolicyRows({ policy }: { policy: ProductPolicy | undefined }) {
  const rows = describePolicy(policy);
  if (rows.length === 0) return null;
  return (
    <View style={styles.list}>
      {rows.map((row) => (
        <View key={row.text} style={styles.row}>
          <Icon name={row.icon} size={18} color="textSecondary" />
          <AppText variant="caption" color="textSecondary" style={styles.text}>
            {row.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  text: { flex: 1 },
});
