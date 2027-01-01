import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { newRequestId } from '@/features/returns/return-request-model';
import { toApiError } from '@/services/api/api-error';

type ConfirmedActionProps = {
  title: string;
  variant?: 'primary' | 'secondary';
  /** Asked before anything is sent. */
  question: string;
  keepTitle: string;
  confirmTitle: string;
  confirmVariant?: 'primary' | 'danger';
  /** Sends the action. The same `requestId` is used until the answer is known. */
  run: (token: string, requestId: string) => Promise<unknown>;
  onDone: () => void;
};

/** A step that takes a second tap. A lost answer is retried with the same key, so nothing happens twice. */
export function ConfirmedAction({ title, variant = 'secondary', question, keepTitle, confirmTitle, confirmVariant = 'primary', run, onDone }: ConfirmedActionProps) {
  const { state, expireSession } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string | null>(null);

  if (state.status !== 'signedIn') return null;
  const token = state.token;

  const confirm = async () => {
    if (busy) return;
    requestId.current ??= newRequestId();
    setBusy(true);
    setError('');
    try {
      await run(token, requestId.current);
      requestId.current = null;
      onDone();
    } catch (failure) {
      const apiError = toApiError(failure);
      if (apiError.status === 401) await expireSession(token);
      if (!apiError.isOutcomeUnknown) requestId.current = null;
      setError(
        apiError.isOutcomeUnknown
          ? 'We could not confirm this. Try again: the same request is sent, so nothing happens twice.'
          : apiError.code === 'RETURN_CANNOT_BE_WITHDRAWN'
            ? `${apiError.message} Pull down to refresh.`
            : apiError.message
      );
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return <PrimaryButton title={title} variant={variant} onPress={() => setConfirming(true)} />;
  }
  return (
    <View style={styles.block}>
      <AppText color="textSecondary">{question}</AppText>
      <View style={styles.row}>
        <View style={styles.grow}>
          <PrimaryButton title={keepTitle} variant="secondary" disabled={busy} onPress={() => { setConfirming(false); setError(''); }} />
        </View>
        <View style={styles.grow}>
          <PrimaryButton title={confirmTitle} variant={confirmVariant} loading={busy} onPress={() => void confirm()} />
        </View>
      </View>
      {error ? (
        <AppText color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
  },
});
