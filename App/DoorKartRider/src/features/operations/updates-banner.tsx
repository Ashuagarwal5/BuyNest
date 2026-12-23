import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Notice } from '@/components/ui/notice';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { needsShop, unconfirmedCash } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { formatCurrency } from '@/utils/money';

/** Unfinished updates, and the cash in them, which the server's "Cash with you" does not include. */
export function UpdatesBanner() {
  const router = useRouter();
  const { status, operations } = useOperations();
  if (status === 'unreadable') return <Notice tone="danger">{Strings.notices.updatesUnreadable}</Notice>;
  if (operations.length === 0) return null;

  const forShop = operations.filter(needsShop).length;
  const others = operations.length - forShop;
  const { collectedPaise, refundedPaise } = unconfirmedCash(operations);
  return (
    <View style={styles.stack}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/updates')} style={({ pressed }) => [styles.stack, pressed && styles.pressed]}>
        {forShop > 0 ? <Notice tone="danger">{Strings.notices.needsShop(forShop)}</Notice> : null}
        {others > 0 ? <Notice tone="warning" icon="clock">{Strings.notices.unfinished(others)}</Notice> : null}
      </Pressable>
      {collectedPaise > 0 ? <Notice tone="info">{Strings.updates.notConfirmedCollected(formatCurrency(collectedPaise))}</Notice> : null}
      {refundedPaise > 0 ? <Notice tone="info">{Strings.updates.notConfirmedRefunded(formatCurrency(refundedPaise))}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  pressed: { opacity: 0.7 },
});
