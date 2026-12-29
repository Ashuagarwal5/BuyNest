import { useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { Strings } from '@/constants/strings';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { isFinancial, type Operation } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { PendingCard } from '@/features/operations/pending-card';
import { ShopButtons } from '@/features/shop/shop-buttons';
import { useTheme } from '@/hooks/use-theme';

const EDGES = ['left', 'right', 'bottom'] as const;

type Look = { title: string; message: string; icon: IconName | null; color: ThemeColor };

function lookOf(operation: Operation | undefined): Look {
  switch (operation?.state) {
    case 'SENDING': return { title: Strings.record.sendingTitle, message: Strings.record.sendingMessage, icon: null, color: 'primary' };
    case 'UNCONFIRMED': return { title: Strings.record.waitingTitle, message: Strings.record.waitingMessage, icon: 'clock', color: 'accentStrong' };
    case 'NOT_SENT': return { title: Strings.record.savedTitle, message: Strings.record.savedMessage, icon: 'offline', color: 'accentStrong' };
    case 'REFUSED': return { title: Strings.record.refusedTitle, message: '', icon: 'warning', color: 'danger' };
    default: return { title: Strings.record.doneTitle, message: '', icon: 'success', color: 'success' };
  }
}

/** What became of an update the rider just confirmed. It stays correct while the app keeps trying. `note`: what to do next. */
export function RecordResult({ id, summary, note }: { id: string; summary: string; note?: string }) {
  const router = useRouter();
  const theme = useTheme();
  const { operations } = useOperations();
  // Gone from the unfinished ones: the server confirmed it (or the rider read why not and removed it, and left).
  const operation = operations.find((entry) => entry.id === id);
  const look = lookOf(operation);

  return (
    <Screen edges={EDGES}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head} accessible accessibilityLiveRegion="polite">
          {look.icon ? <Icon name={look.icon} size={48} color={look.color} /> : <ActivityIndicator size="large" color={theme.primary} />}
          <AppText variant="title" style={styles.centered}>{look.title}</AppText>
          <AppText style={styles.centered}>{summary}</AppText>
          {look.message ? <AppText color="textSecondary" style={styles.centered}>{look.message}</AppText> : null}
          {note ? <AppText variant="bodyStrong" color="accentStrong" style={styles.centered}>{note}</AppText> : null}
        </View>
        {operation && operation.state !== 'SENDING' && (isFinancial(operation) || operation.state === 'REFUSED') ? <PendingCard operation={operation} /> : null}
        <PrimaryButton title={Strings.record.backToToday} onPress={() => router.dismissTo('/')} />
        {operation?.state === 'REFUSED' ? <ShopButtons /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.three },
  head: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  centered: { textAlign: 'center' },
});
