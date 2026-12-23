import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import type { SubmitResult } from '@/features/operations/operation-sender';
import { useOperations } from '@/features/operations/operations-context';
import type { Draft } from '@/features/record/record-model';
import { useIsOffline } from '@/hooks/use-network';

type Failure = Extract<SubmitResult, { ok: false }>['reason'];

const FAILURE_TEXT: Record<Failure, string> = {
  NOT_READY: Strings.record.notReady,
  TASK_BUSY: Strings.record.taskBusy,
  FULL: Strings.record.full,
  STORAGE: Strings.record.notSaved,
  NO_KEYS: Strings.record.noKeys,
};

type SubmitButtonProps = {
  title: string;
  /** Exactly what the rider sees on the screen; it is saved and sent as it is. */
  draft: Draft;
  /** It is saved on the phone (and on its way, when there is signal). */
  onSaved?: (id: string) => void;
};

/** The button that records something. Without signal it offers to save it instead, and says that it is not sent. */
export function SubmitButton({ title, draft, onSaved }: SubmitButtonProps) {
  const { submit } = useOperations();
  const isOffline = useIsOffline();
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const press = async () => {
    setIsBusy(true);
    setFailure(null);
    const result = await submit(draft, { send: !isOffline });
    setIsBusy(false);
    if (result.ok) onSaved?.(result.id);
    else setFailure(result.reason);
  };

  return (
    <View style={styles.stack}>
      {failure ? <Notice tone="danger">{FAILURE_TEXT[failure]}</Notice> : null}
      {isOffline ? <Notice tone="warning" icon="offline">{Strings.record.offline}</Notice> : null}
      <PrimaryButton title={isOffline ? Strings.record.save : title} loading={isBusy} onPress={() => void press()} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
});
