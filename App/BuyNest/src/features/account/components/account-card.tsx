import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ErrorState } from '@/components/ui/error-state';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import { type SignOutOptions, useAuth } from '@/features/auth/auth-context';
import { useWishlist } from '@/features/wishlist/wishlist-context';
import { useTheme } from '@/hooks/use-theme';
import { toApiError } from '@/services/api/api-error';

/** Who is using the app: a guest with a way to sign in, or the signed-in customer with sign out and delete. */
export function AccountCard({ manageAccount = false }: { manageAccount?: boolean }) {
  const theme = useTheme();
  const router = useRouter();
  const { state, signOut, deleteAccount, retrySession } = useAuth();
  const { isInAccount } = useWishlist();
  const [isBusy, setIsBusy] = useState(false);

  const run = async (action: (options?: SignOutOptions) => Promise<void>, confirmLabel: string, options?: SignOutOptions) => {
    setIsBusy(true);
    try {
      await action(options);
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === 'UNSENT_ORDER') confirmDiscard(action, confirmLabel);
      else Alert.alert('Could not finish', apiError.message);
    } finally {
      setIsBusy(false);
    }
  };

  /** An order that may not have reached the shop is only removed from the phone once the customer agrees. */
  const confirmDiscard = (action: (options?: SignOutOptions) => Promise<void>, confirmLabel: string) =>
    Alert.alert(
      'An order has not reached the shop yet',
      'Continuing removes it from this phone. If it did reach the shop, you will find it under Orders when you sign in again. To keep it, stay signed in and send it again from Orders.',
      [
        { text: 'Stay signed in', style: 'cancel' },
        { text: confirmLabel, style: 'destructive', onPress: () => void run(action, confirmLabel, { discardUnsentOrder: true }) },
      ]
    );

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'This removes your sign-in and cannot be undone, and clears your bag, wishlist and saved details from this phone. Orders you have already placed stay with the shop so it can deliver them.',
      [
        { text: 'Keep my account', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void run(deleteAccount, 'Delete account and remove it') },
      ]
    );

  if (state.status === 'loading') {
    return <View style={[styles.card, styles.placeholder, { backgroundColor: theme.primarySoft }]} />;
  }
  if (state.status === 'error') return <ErrorState inline error={state.error} onRetry={retrySession} />;

  const account = state.status === 'signedIn' ? state.account : null;

  return (
    <View style={[styles.card, { backgroundColor: theme.primarySoft }]}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: theme.surface }]}>
          {account?.fullName ? (
            <AppText variant="title" color="primary">{account.fullName.trim().charAt(0).toUpperCase()}</AppText>
          ) : <Icon name="account" size={32} color="primary" />}
        </View>
        <View style={styles.text}>
          {account ? (
            <>
              <AppText variant="heading" numberOfLines={1}>
                {account.fullName ?? 'Welcome back'}
              </AppText>
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {account.email}
              </AppText>
              <AppText variant="captionStrong" color={account.emailVerified ? 'success' : 'textSecondary'}>
                {account.emailVerified ? 'Verified email' : 'Email not verified'}
              </AppText>
            </>
          ) : (
            <>
              <AppText variant="heading">Welcome to DoorKart</AppText>
              <AppText variant="caption" color="textSecondary">
                You are browsing as a guest. Sign in to keep your details on your account.
              </AppText>
            </>
          )}
        </View>
      </View>

      {account ? (
        <View style={styles.actions}>
          <PrimaryButton title="View and edit profile" variant="secondary" onPress={() => router.push('/profile')} />
          {manageAccount ? <>
            <PrimaryButton title="Sign out" variant="secondary" loading={isBusy} onPress={() => void run(signOut, 'Sign out and remove it')} />
            <AppText variant="caption" color="textSecondary">
              {isInAccount
                ? 'Signing out clears your bag and saved details from this phone. Your wishlist stays in your account.'
                : 'Signing out clears your bag, wishlist and saved details from this phone.'}
            </AppText>
            <PrimaryButton title="Delete my account" variant="danger" disabled={isBusy} onPress={confirmDelete} />
          </> : null}
        </View>
      ) : (
        <View style={styles.actions}>
          <PrimaryButton title="Sign in" onPress={() => router.push('/sign-in')} />
          <PrimaryButton title="Create account" variant="secondary" onPress={() => router.push('/register')} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.large,
  },
  placeholder: {
    minHeight: 96,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: Spacing.one,
  },
  actions: {
    gap: Spacing.two,
  },
});
