import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { Notice } from '@/components/ui/notice';
import { RefreshableScroll } from '@/components/ui/refreshable';
import { Screen } from '@/components/ui/screen';
import { StatusNotices } from '@/components/ui/status-notices';
import { Strings } from '@/constants/strings';
import { ShopButtons } from '@/features/shop/shop-buttons';
import { useToday } from '@/features/today/today-context';
import type { Today } from '@/types/rider';

const EDGES = ['left', 'right', 'bottom'] as const;

type TaskScreenProps<T> = {
  /** Finds the task in today's list; undefined when it is no longer there. */
  find: (today: Today) => T | undefined;
  children: (task: T) => ReactNode;
};

/** One delivery or pickup, read from the shared list so it is always as fresh as the list itself. */
export function TaskScreen<T>({ find, children }: TaskScreenProps<T>) {
  const router = useRouter();
  const today = useToday();

  if (today.status === 'loading') return <Screen edges={EDGES}><LoadingState /></Screen>;
  if (today.status === 'error') {
    return <Screen edges={EDGES}><ErrorState error={today.error} onRetry={() => today.reload()} /></Screen>;
  }
  const task = find(today.data);
  if (task === undefined) {
    return (
      <Screen edges={EDGES}>
        <EmptyState
          icon="info"
          title={Strings.delivery.goneTitle}
          message={Strings.delivery.goneMessage}
          actionLabel={Strings.delivery.backToToday}
          onAction={() => router.dismissTo('/')}
        />
      </Screen>
    );
  }
  return (
    <Screen edges={EDGES}>
      <RefreshableScroll data={today}>
        <StatusNotices data={today} />
        {children(task)}
        <Notice tone="info">{Strings.notices.useMyDay}</Notice>
        <ShopButtons />
      </RefreshableScroll>
    </Screen>
  );
}
