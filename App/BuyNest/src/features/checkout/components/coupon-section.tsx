import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import {
  cleanCouponCode,
  type CouponState,
  couponTerms,
  couponTitle,
  MAX_COUPON_LENGTH,
  type OfferedCoupon,
  sortCoupons,
} from '@/features/checkout/coupons';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency } from '@/utils/money';

const FIRST_OFFERS = 2;

type CouponSectionProps = {
  /** What the shop offers this customer. */
  offers: OfferedCoupon[];
  subtotal: number;
  /** The code the customer chose, "" for none. */
  code: string;
  coupon: CouponState;
  /** The shop is looking at the code right now; otherwise it waits for the address or a connection. */
  isChecking: boolean;
  disabled: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
};

/** "Have a coupon?": type a code, or pick one the shop offers. The shop alone decides whether it works. */
export function CouponSection({ offers, subtotal, code, coupon, isChecking, disabled, onApply, onRemove }: CouponSectionProps) {
  const theme = useTheme();
  const [typed, setTyped] = useState(code);
  const [showAll, setShowAll] = useState(false);

  const apply = (value: string) => {
    const next = cleanCouponCode(value);
    if (!next || disabled) return;
    setTyped(next);
    onApply(next);
  };

  if (coupon.status === 'applied' || coupon.status === 'unconfirmed') {
    return (
      <View style={[styles.chosen, { backgroundColor: theme.primarySoft }]}>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{code}</AppText>
          <AppText
            variant="caption"
            color={coupon.status === 'applied' ? 'success' : 'textSecondary'}
            accessibilityLiveRegion="polite">
            {coupon.status === 'applied'
              ? `You save ${formatCurrency(coupon.discount)}`
              : isChecking ? 'Checking your coupon…' : 'Checked together with your exact total.'}
          </AppText>
        </View>
        <PrimaryButton
          title="Remove"
          size="small"
          variant="secondary"
          accessibilityLabel={`Remove coupon ${code}`}
          disabled={disabled}
          onPress={() => {
            setTyped('');
            onRemove();
          }}
        />
      </View>
    );
  }

  const sorted = sortCoupons(offers, subtotal);
  const shown = showAll ? sorted : sorted.slice(0, FIRST_OFFERS);

  return (
    <View style={styles.section}>
      <View style={styles.entry}>
        <View style={styles.flex}>
          <FormField
            label="Have a coupon?"
            placeholder="Enter code"
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={() => apply(typed)}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="done"
            maxLength={MAX_COUPON_LENGTH}
          />
        </View>
        <PrimaryButton
          title="Apply"
          variant="secondary"
          accessibilityLabel="Apply this coupon code"
          disabled={disabled || !typed.trim()}
          onPress={() => apply(typed)}
        />
      </View>
      {coupon.status === 'problem' ? (
        <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">
          {coupon.message}
        </AppText>
      ) : null}
      {shown.map((offer) => {
        const missing = offer.minimumOrder - subtotal;
        return (
          <View key={offer.code} style={[styles.offer, { borderColor: theme.border }]}>
            <View style={styles.flex}>
              <AppText variant="bodyStrong">{couponTitle(offer)}</AppText>
              <AppText variant="captionStrong" color="primary">{offer.code}</AppText>
              <AppText variant="caption" color="textSecondary">{couponTerms(offer)}</AppText>
              {missing > 0 ? (
                <AppText variant="captionStrong" color="accent">
                  Add {formatCurrency(missing)} more to use this coupon.
                </AppText>
              ) : null}
            </View>
            {missing <= 0 ? (
              <PrimaryButton
                title="Apply"
                size="small"
                variant="secondary"
                accessibilityLabel={`Apply coupon ${offer.code}`}
                disabled={disabled}
                onPress={() => apply(offer.code)}
              />
            ) : null}
          </View>
        );
      })}
      {!showAll && sorted.length > FIRST_OFFERS ? (
        <PrimaryButton title={`Show all ${sorted.length} coupons`} size="small" variant="secondary" onPress={() => setShowAll(true)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  section: {
    gap: Spacing.two,
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.medium,
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  offer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
