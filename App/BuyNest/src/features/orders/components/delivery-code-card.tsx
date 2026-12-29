import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { groupedCode, spokenCode } from '@/features/orders/delivery-code';
import type { DeliveryCodeData } from '@/features/orders/use-delivery-code';
import { useTheme } from '@/hooks/use-theme';
import { formatTime } from '@/utils/date';

/** The code the customer reads out at the door. Same advice as in the email that carries it. */
export function DeliveryCodeCard({ code }: { code: DeliveryCodeData }) {
  const router = useRouter();
  const theme = useTheme();
  const { view, answer, error } = code;

  if (view === 'hidden') return null;
  return (
    <SectionCard title="Your delivery code">
      {view === 'signIn' ? (
        <>
          <AppText color="textSecondary">Sign in to the account used for this order to see its code. The code is also emailed to you.</AppText>
          <PrimaryButton title="Sign in" onPress={() => router.push('/sign-in')} />
        </>
      ) : null}
      {view === 'otherAccount' ? (
        <AppText color="textSecondary">This order was placed with another account. The code is emailed to that account.</AppText>
      ) : null}
      {view === 'loading' ? <ActivityIndicator color={theme.primary} accessibilityLabel="Loading your delivery code" /> : null}
      {view === 'waiting' ? (
        <>
          <AppText>Your 6-digit code appears here when the delivery person is at your door.</AppText>
          <AppText variant="caption" color="textSecondary">This page updates by itself. The code is also emailed to you.</AppText>
        </>
      ) : null}
      {answer?.state === 'READY' ? (
        <>
          <View style={[styles.code, { backgroundColor: theme.primarySoft }]}>
            <AppText
              style={styles.digits}
              color="text"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.4}
              accessibilityLiveRegion="polite"
              accessibilityLabel={`Your delivery code is ${spokenCode(answer.code)}`}>
              {groupedCode(answer.code)}
            </AppText>
          </View>
          <AppText variant="caption" color="textSecondary">Works until {formatTime(answer.expiresAt)}.</AppText>
          <AppText variant="bodyStrong">Read it to the delivery person only when your order is in front of you.</AppText>
          <AppText variant="caption" color="textSecondary">
            Never give this code to anyone on the phone. If nobody is at your door, do not share it and call the shop.
          </AppText>
        </>
      ) : null}
      {view === 'verified' ? (
        <View style={styles.row}>
          <Icon name="success" color="success" />
          <AppText style={styles.grow} accessibilityLiveRegion="polite">Delivery confirmed. You do not need a code any more.</AppText>
        </View>
      ) : null}
      {error && view !== 'otherAccount' && view !== 'signIn' ? (
        <>
          <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">
            {view === 'failed' ? 'Could not load your code.' : 'Could not refresh.'} {error.message}
          </AppText>
          <PrimaryButton title="Try again" variant="secondary" onPress={code.reload} />
        </>
      ) : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  code: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
    borderRadius: Radius.medium,
  },
  digits: {
    fontFamily: Fonts.mono,
    fontSize: 40,
    lineHeight: 48,
    fontWeight: 700,
    letterSpacing: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  grow: {
    flex: 1,
  },
});
