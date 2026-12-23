import { createContext, type PropsWithChildren, use, useEffect, useEffectEvent, useRef, useState } from 'react';

import type { AppliedTask } from '@/features/operations/applied-tasks';
import { OperationSender, type SenderApi, type SenderState, type SendNowResult, type SubmitResult } from '@/features/operations/operation-sender';
import { operationStore } from '@/features/operations/operation-store';
import type { Draft } from '@/features/record/record-model';
import { supportsActions } from '@/features/session/api-version';
import { useRiderSession, useSession } from '@/features/session/session-context';
import { useToday } from '@/features/today/today-context';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { useIsOffline } from '@/hooks/use-network';
import { fetchToday, lookupOperation, sendAction, sendReport } from '@/services/api/rider-api';
import { ApiError } from '@/services/api/rider-errors';
import { newRequestId } from '@/utils/request-id';

type OperationsValue = SenderState & {
  /** The server is new enough for the app to record anything. */
  canRecord: boolean;
  submit: (draft: Draft, options: { send: boolean }) => Promise<SubmitResult>;
  prepareToSend: (id: string) => Promise<SendNowResult>;
  sendSaved: (id: string) => Promise<void>;
  check: (id: string) => Promise<void>;
  report: (id: string) => Promise<ApiError | null>;
  dismiss: (id: string) => Promise<boolean>;
};

const LOADING: SenderState = { status: 'loading', operations: [], othersCount: 0, confirmed: new Set(), busy: new Set() };

const OperationsContext = createContext<OperationsValue | null>(null);

/** The signed-in rider's unfinished updates, and the only way to send one. Ends with the sign-in, like the list. */
export function OperationsProvider({ children }: PropsWithChildren) {
  const session = useRiderSession();
  const riderId = session?.rider.id;
  const canRecord = session !== null && supportsActions(session.apiVersion);
  const isOffline = useIsOffline();
  const { authorized } = useSession();
  const { markApplied, reload } = useToday();
  const sender = useRef<OperationSender | null>(null);
  const [state, setState] = useState<SenderState>(LOADING);
  const onConfirmed = useEffectEvent((taskId: string, task: AppliedTask) => markApplied(taskId, task));
  const onRefused = useEffectEvent(() => reload({ silent: true }));

  useEffect(() => {
    if (!riderId) return undefined;
    // Never with someone else's sign-in: this rider's cash would be recorded against them.
    const asThisRider = <T,>(request: (token: string) => Promise<T>): Promise<T> =>
      authorized((token, signedIn) => (signedIn === riderId ? request(token) : Promise.reject(new ApiError('OTHER_RIDER'))));
    const api: SenderApi = {
      act: (request) => asThisRider((token) => sendAction(token, request)),
      lookup: (requestId) => asThisRider((token) => lookupOperation(token, requestId)),
      report: (body) => asThisRider((token) => sendReport(token, body)),
      currentKeys: async () => {
        const today = await asThisRider((token) => fetchToday({ token, signal: new AbortController().signal }));
        return new Map([...today.deliveries, ...today.pickups].map((task) => [task.id, task.attemptKey]));
      },
    };
    const next: OperationSender = new OperationSender({
      riderId,
      store: operationStore,
      api,
      now: Date.now,
      newId: () => newRequestId(),
      later: (work, ms) => {
        const timer = setTimeout(work, ms);
        return () => clearTimeout(timer);
      },
      onChange: () => setState(next.getState()),
      onConfirmed: (operation, answer) => onConfirmed(operation.taskId, { action: operation.action, answer, at: Date.now() }),
      onRefused: () => onRefused(),
    });
    sender.current = next;
    void next.start();
    return () => {
      next.stop();
      sender.current = null;
    };
  }, [authorized, riderId]);

  const canRepeat = canRecord && !isOffline;
  useEffect(() => sender.current?.setCanRepeat(canRepeat), [canRepeat, riderId]);
  useForegroundRefresh(() => sender.current?.nudge(), null);

  const value: OperationsValue = {
    ...state,
    canRecord,
    submit: async (draft, options) => (await sender.current?.submit(draft, options)) ?? { ok: false, reason: 'NOT_READY' },
    prepareToSend: async (id) => (await sender.current?.prepareToSend(id)) ?? 'NO_ANSWER',
    sendSaved: async (id) => sender.current?.sendSaved(id),
    check: async (id) => sender.current?.check(id),
    report: async (id) => (await sender.current?.report(id)) ?? null,
    dismiss: async (id) => (await sender.current?.dismiss(id)) ?? false,
  };
  return <OperationsContext value={value}>{children}</OperationsContext>;
}

export function useOperations(): OperationsValue {
  const value = use(OperationsContext);
  if (!value) throw new Error('useOperations must be used inside <OperationsProvider>');
  return value;
}
