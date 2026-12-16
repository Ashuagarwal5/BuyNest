import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Spacing } from '@/constants/theme';
import { SaleCountdown } from '@/features/catalog/components/sale-countdown';
import { useSale } from '@/features/catalog/use-sale';
import { formatCurrency, getDiscountPercent } from '@/utils/money';

type PriceDisplayProps = {
  sellingPrice: number;
  mrp: number;
  /** Set while a timed sale runs, to show the countdown and fall back to this price afterwards. */
  regularPrice?: number;
  saleEndsAt?: number;
  size?: 'small' | 'large';
};

export function PriceDisplay({ sellingPrice, mrp, regularPrice, saleEndsAt, size = 'small' }: PriceDisplayProps) {
  const sale = useSale({ sellingPrice, regularPrice, saleEndsAt });
  const price = sale.sellingPrice;
  const discount = getDiscountPercent(mrp, price);

  return (
    <View style={styles.wrapper}>
      <View style={styles.container}>
        <AppText variant={size === 'large' ? 'title' : 'bodyStrong'} color={sale.remainingMs !== null ? 'danger' : undefined}>
          {formatCurrency(price)}
        </AppText>
        {discount > 0 ? (
          <>
            <AppText
              variant={size === 'large' ? 'body' : 'caption'}
              color="textSecondary"
              accessibilityLabel={`MRP ${formatCurrency(mrp)}`}
              style={styles.mrp}>
              {formatCurrency(mrp)}
            </AppText>
            <AppText variant={size === 'large' ? 'bodyStrong' : 'captionStrong'} color="success">
              {discount}% off
            </AppText>
          </>
        ) : null}
      </View>
      {sale.remainingMs !== null ? <SaleCountdown remainingMs={sale.remainingMs} long /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.one,
  },
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: Spacing.two,
  },
  mrp: {
    textDecorationLine: 'line-through',
  },
});
