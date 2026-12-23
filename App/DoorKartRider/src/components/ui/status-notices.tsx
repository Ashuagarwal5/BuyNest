import { StyleSheet, View } from 'react-native';

import { Notice } from '@/components/ui/notice';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { supportsActions } from '@/features/session/api-version';
import { expiryState } from '@/features/session/expiry';
import { useRiderSession } from '@/features/session/session-context';
import type { ApiData } from '@/hooks/use-api-data';
import { useIsOffline } from '@/hooks/use-network';
import { useNow } from '@/hooks/use-now';
import { formatTime } from '@/utils/date';

/** What the rider should know before trusting the screen: no signal, old data, an ending sign-in, an older server. */
export function StatusNotices({ data }: { data?: ApiData<unknown> }) {
  const session = useRiderSession();
  const isOffline = useIsOffline();
  const now = useNow();
  if (!session) return null;

  const expiry = expiryState(session.expiresAt, now);
  const staleSince = data?.status === 'success' && data.refreshError ? data.loadedAt : null;
  if (!isOffline && staleSince === null && expiry === 'ok' && supportsActions(session.apiVersion)) return null;
  return (
    <View style={styles.stack}>
      {isOffline ? <Notice tone="warning" icon="offline">{Strings.notices.offline}</Notice> : null}
      {staleSince !== null ? <Notice tone="warning" icon="clock">{Strings.notices.refreshFailed(formatTime(staleSince))}</Notice> : null}
      {expiry === 'soon' ? <Notice tone="warning" icon="clock">{Strings.notices.sessionEndsAt(formatTime(session.expiresAt))}</Notice> : null}
      {expiry === 'ended' ? <Notice tone="warning" icon="clock">{Strings.notices.sessionEnding}</Notice> : null}
      {supportsActions(session.apiVersion) ? null : <Notice tone="info">{Strings.notices.readOnly}</Notice>}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
});
