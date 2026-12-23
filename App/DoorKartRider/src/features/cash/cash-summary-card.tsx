import { StyleSheet, View } from 'react-native';

import { SectionCard } from '@/components/ui/section-card';
import { ValueRow } from '@/components/ui/value-row';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import type { CashSummary } from '@/types/rider';
import { formatCurrency, formatSigned } from '@/utils/money';

/** One day of the rider's cash, from what they started with to what they held at the end. */
export function CashSummaryCard({ title, cash }: { title: string; cash: CashSummary }) {
  return (
    <SectionCard title={title}>
      <View style={styles.rows}>
        <ValueRow label={Strings.cash.opening} value={formatCurrency(cash.openingPaise)} />
        <ValueRow label={Strings.cash.collected} value={formatSigned(cash.collectedPaise)} />
        {/* The server sends these two as positive amounts; `0 -` keeps a zero from reading as "-₹0". */}
        <ValueRow label={Strings.cash.refundsPaid} value={formatSigned(0 - cash.refundsPaidPaise)} />
        <ValueRow label={Strings.cash.handedOver} value={formatSigned(0 - cash.handedOverPaise)} />
        {cash.correctionsPaise !== 0 ? <ValueRow label={Strings.cash.corrections} value={formatSigned(cash.correctionsPaise)} /> : null}
        <ValueRow label={Strings.cash.closing} value={formatCurrency(cash.closingPaise)} strong />
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  rows: { gap: Spacing.one },
});
