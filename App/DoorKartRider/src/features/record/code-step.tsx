import { useRef, useState } from 'react';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { Strings } from '@/constants/strings';
import { codeDigits, resendWait } from '@/features/record/door-model';
import { useSession } from '@/features/session/session-context';
import { useToday } from '@/features/today/today-context';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { useIsOffline } from '@/hooks/use-network';
import { useNow } from '@/hooks/use-now';
import { checkCode, fetchCodeState, sendCode } from '@/services/api/rider-api';
import { toApiError } from '@/services/api/rider-errors';
import type { Delivery, Verification } from '@/types/rider';
import { formatTime } from '@/utils/date';

const EMAIL_CHECK_MS = 4_000;
/** The server gives five tries; how many are left is worth a line only once one was wrong. */
const ALL_TRIES = 5;

type CodeStepProps = {
  delivery: Delivery;
  verification: Verification;
  /** The server's newest answer about the code. */
  onAnswer: (verification: Verification | null) => void;
  onSkip: () => void;
};

/**
 * The customer's delivery code: send it, then type what the customer reads out. Only online, and nothing is saved on
 * the phone: no cash moves here, and every request is safe to repeat. The code never reaches this app by itself.
 */
export function CodeStep({ delivery, verification, onAnswer, onSkip }: CodeStepProps) {
  const { authorized } = useSession();
  const { reload } = useToday();
  const isOffline = useIsOffline();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'check' | 'look' | null>(null);
  const [error, setError] = useState<string>();
  const [sentAt, setSentAt] = useState<number | null>(null);
  // Counts requests, so a slow look at the state can never overwrite the answer of something newer.
  const turn = useRef(0);

  const { state, rule } = verification;
  const isOptional = rule === 'OPTIONAL';

  /** Reads where the code stands, quietly: after the shop helped, or while the email is on its way. */
  const look = async () => {
    turn.current += 1;
    const mine = turn.current;
    const answer = await authorized((token) => fetchCodeState(token, delivery.id));
    if (mine === turn.current) onAnswer(answer);
    return answer;
  };

  const run = async (kind: 'send' | 'check' | 'look', work: () => Promise<unknown>) => {
    turn.current += 1;
    setBusy(kind);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      const problem = toApiError(failure);
      setError(problem.message);
      if (problem.category === 'STALE_TASK' || problem.category === 'NOT_ON_LIST') {
        reload({ silent: true });
      } else if (kind !== 'look') {
        // A wrong code is typed again; without an answer it may have been right, so it stays.
        if (!problem.isOutcomeUnknown) setCode('');
        const now = await look().catch(() => null);
        // The card itself then says why the code no longer works; once is enough.
        if (kind === 'check' && (now?.state === 'LOCKED' || now?.state === 'EXPIRED')) setError(undefined);
      }
    } finally {
      setBusy(null);
    }
  };

  const send = () => run('send', async () => {
    const answer = await authorized((token) => sendCode(token, delivery.id, delivery.attemptKey));
    setSentAt(Date.now());
    setCode('');
    onAnswer(answer);
    reload({ silent: true });
  });
  const check = () => {
    if (code.length !== 6) return setError(Strings.door.enterAll);
    return void run('check', async () => {
      onAnswer(await authorized((token) => checkCode(token, delivery.id, delivery.attemptKey, code)));
      reload({ silent: true });
    });
  };

  // Also on returning to the app, for example from a call to the shop.
  const isEmailLeaving = state === 'SENT' && verification.emailStatus === 'PENDING';
  useForegroundRefresh(() => {
    if (busy === null && !isOffline) look().catch(() => undefined);
  }, isEmailLeaving ? EMAIL_CHECK_MS : null);

  const skip = isOptional ? <PrimaryButton title={Strings.door.skip} variant="secondary" disabled={busy !== null} onPress={onSkip} /> : null;
  if (isOffline) {
    return (
      <>
        <Notice tone="warning" icon="offline">{isOptional ? Strings.door.offlineOptional : Strings.door.offlineRequired}</Notice>
        {skip}
      </>
    );
  }

  const isWaitingForCode = verification.canSend && state === 'SENT';
  return (
    <>
      <SectionCard title={Strings.door.codeTitle}>
        {!verification.canSend ? <Notice tone="warning">{Strings.door.noAccount}</Notice> : null}
        {isWaitingForCode ? (
          <>
            <AppText>{Strings.door.ask}</AppText>
            <FormField
              label={Strings.door.codeLabel}
              keyboardType="number-pad"
              autoComplete="off"
              value={code}
              error={error}
              editable={busy === null}
              hint={hintOf(verification)}
              onChangeText={(text) => {
                setCode(codeDigits(text));
                setError(undefined);
              }}
            />
            {verification.emailStatus === 'FAILED' ? <AppText variant="caption" color="accentStrong">{Strings.door.emailFailed}</AppText> : null}
            <PrimaryButton title={Strings.door.check} loading={busy === 'check'} disabled={busy !== null && busy !== 'check'} onPress={check} />
            <SendAgainButton sentAt={sentAt} isBusy={busy !== null} isSending={busy === 'send'} onPress={() => void send()} />
          </>
        ) : null}
        {verification.canSend && !isWaitingForCode ? (
          <>
            <AppText>{state === 'LOCKED' ? Strings.door.locked : state === 'EXPIRED' ? Strings.door.expired : Strings.door.sendFirst}</AppText>
            <PrimaryButton
              title={state === 'NOT_SENT' ? Strings.door.send : Strings.door.sendNew}
              loading={busy === 'send'}
              disabled={busy !== null && busy !== 'send'}
              onPress={() => void send()}
            />
          </>
        ) : null}
        {error && !isWaitingForCode ? <AppText color="danger" accessibilityLiveRegion="polite">{error}</AppText> : null}
      </SectionCard>
      {skip}
      {/* The shop's buttons are under this on every task screen. */}
      <AppText color="textSecondary">{Strings.door.shopHelp}</AppText>
      <PrimaryButton title={Strings.door.lookAgain} variant="secondary" loading={busy === 'look'} disabled={busy !== null && busy !== 'look'} onPress={() => void run('look', look)} />
    </>
  );
}

function hintOf({ expiresAt, triesLeft }: Verification): string {
  return [
    ...(expiresAt ? [Strings.door.worksUntil(formatTime(expiresAt))] : []),
    ...(triesLeft !== null && triesLeft < ALL_TRIES ? [Strings.door.triesLeft(triesLeft)] : []),
  ].join(' ');
}

/** Its own component, so that only this button is drawn again every second. */
function SendAgainButton({ sentAt, isBusy, isSending, onPress }: { sentAt: number | null; isBusy: boolean; isSending: boolean; onPress: () => void }) {
  const wait = resendWait(sentAt, useNow(1_000));
  return (
    <PrimaryButton
      title={wait > 0 ? Strings.door.sendAgainIn(wait) : Strings.door.sendAgain}
      variant="secondary"
      loading={isSending}
      disabled={!isSending && (isBusy || wait > 0)}
      onPress={onPress}
    />
  );
}
