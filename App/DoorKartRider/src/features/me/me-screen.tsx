import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ChoiceRow } from '@/components/ui/choice-row';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { StatusNotices } from '@/components/ui/status-notices';
import { ValueRow } from '@/components/ui/value-row';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { useOperations } from '@/features/operations/operations-context';
import { useRiderSession, useSession } from '@/features/session/session-context';
import { ShopButtons } from '@/features/shop/shop-buttons';
import { useThemePreference } from '@/features/theme/theme-context';
import { THEME_PREFERENCES } from '@/features/theme/theme-storage';
import { API_BASE_URL } from '@/services/api/config';
import { toApiError } from '@/services/api/rider-errors';
import { formatDateTime } from '@/utils/date';

const EDGES = ['left', 'right'] as const;
const THEMES = THEME_PREFERENCES.map((value) => ({ value, title: Strings.me.themes[value] }));

export function MeScreen() {
  const router = useRouter();
  const session = useRiderSession();
  const { signOut } = useSession();
  const { preference, setPreference } = useThemePreference();
  const { operations } = useOperations();
  if (!session) return null;

  const confirmSignOut = () =>
    Alert.alert(Strings.me.signOutTitle, operations.length > 0 ? Strings.me.signOutPending(operations.length) : Strings.me.signOutMessage, [
      { text: Strings.common.cancel, style: 'cancel' },
      {
        text: Strings.me.signOut,
        style: 'destructive',
        onPress: () => {
          signOut().catch((error: unknown) => Alert.alert(Strings.me.signOutProblemTitle, toApiError(error).message));
        },
      },
    ]);

  return (
    <Screen edges={EDGES}>
      <ScrollView contentContainerStyle={styles.content}>
        <StatusNotices />
        <SectionCard title={Strings.me.account}>
          <View>
            <AppText variant="heading">{session.rider.name}</AppText>
            <AppText color="textSecondary">{session.rider.email}</AppText>
          </View>
          <ValueRow label={Strings.me.signedInUntil} value={formatDateTime(session.expiresAt)} />
        </SectionCard>
        <PrimaryButton
          title={Strings.me.history}
          variant="secondary"
          icon={<Icon name="history" size={20} color="primary" />}
          onPress={() => router.push('/history')}
        />
        <PrimaryButton
          title={Strings.me.updates(operations.length)}
          variant="secondary"
          icon={<Icon name="clock" size={20} color="primary" />}
          onPress={() => router.push('/updates')}
        />
        <SectionCard title={Strings.me.shop}>
          <ShopButtons withWhatsApp />
        </SectionCard>
        <SectionCard title={Strings.me.appearance}>
          <ChoiceRow label={Strings.me.appearance} options={THEMES} value={preference} onChange={setPreference} />
        </SectionCard>
        <SectionCard title={Strings.me.app}>
          <View style={styles.rows}>
            <ValueRow label={Strings.me.appVersion} value={Constants.expoConfig?.version ?? '-'} />
            <ValueRow label={Strings.me.serverVersion} value={String(session.apiVersion)} />
            <ValueRow label={Strings.me.server} value={API_BASE_URL} />
          </View>
        </SectionCard>
        <PrimaryButton title={Strings.me.signOut} variant="danger" onPress={confirmSignOut} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.three },
  rows: { gap: Spacing.one },
});
