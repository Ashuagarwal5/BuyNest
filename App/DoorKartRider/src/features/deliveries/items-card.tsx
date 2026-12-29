import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import type { TaskItem } from '@/types/rider';

/** What to hand over, or what to collect: the count first, so nothing is missed. */
export function ItemsCard({ title, items }: { title: string; items: TaskItem[] }) {
  return (
    <SectionCard title={title}>
      {items.map((item, index) => (
        <View key={`${index}:${item.productName}`} accessible style={styles.row}>
          <AppText variant="bodyStrong" color="primary" style={styles.count}>{`${item.quantity} ×`}</AppText>
          <View style={styles.name}>
            <AppText>{item.productName}</AppText>
            {item.packLabel ? <AppText variant="caption" color="textSecondary">{item.packLabel}</AppText> : null}
            {item.openBox ? <StatusBadge label={Strings.door.openBox} color="primary" /> : null}
          </View>
        </View>
      ))}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two },
  count: { minWidth: 36 },
  name: { flex: 1, gap: Spacing.half },
});
