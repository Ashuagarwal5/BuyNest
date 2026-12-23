import { EmptyState } from '@/components/ui/empty-state';
import type { IconName } from '@/components/ui/icon';
import { Strings } from '@/constants/strings';
import type { ApiError } from '@/services/api/rider-errors';

type ErrorStateProps = {
  error: ApiError;
  onRetry: () => void;
};

function describe(error: ApiError): { icon: IconName; title: string } {
  switch (error.code) {
    case 'NETWORK_ERROR':
      return { icon: 'offline', title: Strings.errors.noConnectionTitle };
    case 'TIMEOUT':
      return { icon: 'offline', title: Strings.errors.tooLongTitle };
    default:
      return { icon: 'info', title: Strings.errors.otherTitle };
  }
}

/** Full-screen failure for a server-driven screen, always with a way to try again. */
export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const { icon, title } = describe(error);

  return (
    <EmptyState
      icon={icon}
      title={title}
      message={error.message}
      actionLabel={Strings.common.tryAgain}
      onAction={onRetry}
    />
  );
}
