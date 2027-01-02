import { ScrollView, StyleSheet } from 'react-native';

import { EmptyState } from '@/components/ui/empty-state';
import type { IconName } from '@/components/ui/icon';
import type { ApiError } from '@/services/api/api-error';

type ErrorStateProps = {
  error: ApiError;
  onRetry: () => void;
  /** For a failure shown inside a page that already scrolls. */
  inline?: boolean;
};

function describe(error: ApiError): { icon: IconName; title: string } {
  switch (error.code) {
    case 'NETWORK_ERROR':
      return { icon: 'offline', title: 'No connection' };
    case 'TIMEOUT':
      return { icon: 'offline', title: 'This is taking too long' };
    default:
      return { icon: 'info', title: 'Something went wrong' };
  }
}

/**
 * Full-screen failure for a server-driven screen, always with a way to try again.
 * It scrolls when it does not fit, so the button stays reachable on a phone held sideways.
 */
export function ErrorState({ error, onRetry, inline = false }: ErrorStateProps) {
  const { icon, title } = describe(error);
  const message = (
    <EmptyState
      icon={icon}
      title={title}
      message={error.message}
      actionLabel="Try again"
      onAction={onRetry}
    />
  );

  if (inline) return message;

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {message}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
  },
});
