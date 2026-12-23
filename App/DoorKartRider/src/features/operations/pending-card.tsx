import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { canDismiss, needsShop, type Operation } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { pendingText } from '@/features/operations/pending-text';

/** Stands in for a task's buttons while an update for it is unfinished. */
export function PendingCard({ operation }: { operation: Operation }) {
  const router = useRouter();
  const { dismiss } = useOperations();
  const [isStuck, setIsStuck] = useState(false);
  const isSending = operation.state === 'SENDING';

  return (
    <View style={styles.stack}>
      <Notice tone={needsShop(operation) ? 'danger' : 'warning'} icon={isSending ? 'clock' : undefined}>{pendingText(operation)}</Notice>
      {operation.state === 'REFUSED' && operation.problem ? <AppText>{operation.problem.message}</AppText> : null}
      {isStuck ? <AppText color="danger">{Strings.updates.cannotRemove}</AppText> : null}
      {canDismiss(operation) ? (
        <PrimaryButton
          title={operation.state === 'NOT_SENT' ? Strings.updates.delete : Strings.updates.dismiss}
          variant="secondary"
          onPress={() => void dismiss(operation.id).then((isRemoved) => setIsStuck(!isRemoved))}
        />
      ) : null}
      {isSending ? null : <PrimaryButton title={Strings.record.openUpdates} variant="secondary" onPress={() => router.push('/updates')} />}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
});
