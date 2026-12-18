import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { TextLink } from '@/components/ui/text-link';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { describeReturn, formatShopDay, newRequestId, REASON_LABEL } from '@/features/returns/return-request-model';
import { type ApiData, useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { toApiError } from '@/services/api/api-error';
import { fetchOrderReturns, withdrawReturnRequest } from '@/services/api/returns-api';
import type { CustomerReturn, OrderReturns } from '@/types/returns';
import { formatDateTime } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

export type OrderReturnsData = ApiData<OrderReturns | null>;

/**
 * The order's return options and cases, for a delivered order of the signed-in customer; null when there is
 * nothing to show (signed out, not delivered, or an order this account did not place). Loads again whenever
 * the order screen comes back into view, for example after sending a request.
 */
export function useOrderReturns(orderNumber: string, delivered: boolean): OrderReturnsData {
  const { state, expireSession } = useAuth();
  const session = state.status === 'signedIn' && delivered ? { accountId: state.account.id, token: state.token } : null;
  const [visits, setVisits] = useState(0);
  useFocusEffect(useCallback(() => { setVisits((value) => value + 1); }, []));

  return useApiData(`order-returns:${session?.accountId ?? 'none'}:${orderNumber}:${visits}`, async (signal) => {
    if (!session) return null;
    try {
      return await fetchOrderReturns(session.token, orderNumber, signal);
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) await expireSession(session.token);
      // A guest order, or one placed with another account: returns are not offered in the app.
      if (apiError.code === 'ORDER_NOT_FOUND') return null;
      throw apiError;
    }
  });
}

/** The Returns part of the order screen: each case's progress, and the way to start a new request. */
export function OrderReturnsSection({ orderNumber, returns }: { orderNumber: string; returns: OrderReturnsData }) {
  const router = useRouter();

  if (returns.status === 'loading') {
    return (
      <SectionCard title="Returns">
        <AppText variant="caption" color="textSecondary">
          Checking returns for this order…
        </AppText>
      </SectionCard>
    );
  }
  if (returns.status === 'error') {
    return (
      <SectionCard title="Returns">
        <AppText color="danger" accessibilityLiveRegion="polite">
          Could not check returns. {returns.error.message}
        </AppText>
        <TextLink title="Try again" onPress={returns.reload} />
      </SectionCard>
    );
  }
  if (!returns.data) return null;

  const { eligibility, cases } = returns.data;
  // Why a new request cannot be sent, unless a case below already says it (an open return) or nothing applies yet.
  const blockedMessage =
    !eligibility.canRequest && eligibility.blockedReason !== 'RETURN_OPEN' && eligibility.blockedReason !== 'NOT_DELIVERED'
      ? eligibility.message
      : null;
  if (cases.length === 0 && !eligibility.canRequest && eligibility.blockedReason === 'NOT_DELIVERED') return null;

  return (
    <SectionCard title="Returns">
      {cases.map((row) => (
        <ReturnCaseCard key={row.id} orderNumber={orderNumber} row={row} onChanged={returns.reload} />
      ))}

      {eligibility.canRequest ? (
        <View style={styles.block}>
          {eligibility.lastDay ? (
            <AppText variant="caption" color="textSecondary">
              Returns are open until {formatShopDay(eligibility.lastDay)}.
            </AppText>
          ) : null}
          <PrimaryButton
            title="Return items"
            variant={cases.length > 0 ? 'secondary' : 'primary'}
            onPress={() => router.push({ pathname: '/return-request/[id]', params: { id: orderNumber } })}
          />
        </View>
      ) : blockedMessage ? (
        <AppText variant="caption" color="textSecondary">
          {blockedMessage}
        </AppText>
      ) : null}

      <TextLink title="Questions? Call the shop" onPress={() => router.push('/help')} />
    </SectionCard>
  );
}

function amountLine(row: CustomerReturn): string | null {
  if (row.refundPaid) return `Refund paid: ${formatCurrency(row.refundPaid)}`;
  if (row.status === 'REJECTED' || row.status === 'WITHDRAWN') return `Refund asked: ${formatCurrency(row.requestedAmount)}`;
  if (row.approvedAmount !== null) return row.approvedAmount > 0 ? `Refund approved: ${formatCurrency(row.approvedAmount)}` : 'No refund for this return';
  return row.requestedAmount > 0 ? `Refund asked: ${formatCurrency(row.requestedAmount)} (the shop confirms it after checking the items)` : null;
}

function ReturnCaseCard({ orderNumber, row, onChanged }: { orderNumber: string; row: CustomerReturn; onChanged: () => void }) {
  const theme = useTheme();
  const stage = describeReturn(row);
  const amount = amountLine(row);
  const items = row.items
    .map((item) => `${item.productName}${item.packLabel ? ` - ${item.packLabel}` : ''} × ${item.receivedQuantity ?? item.quantity}`)
    .join(', ');

  return (
    <View style={[styles.case, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={styles.caseHeader}>
        <AppText variant="captionStrong">Return {row.reference}</AppText>
        <StatusBadge label={stage.label} color={stage.tone} />
      </View>
      <AppText variant="caption" color="textSecondary">
        {row.requestedBy === 'CUSTOMER' ? `Requested ${formatDateTime(row.createdAt)}` : `Opened by the shop ${formatDateTime(row.createdAt)}`}
        {row.reason ? ` · ${REASON_LABEL[row.reason]}` : ''}
      </AppText>
      {items ? <AppText>{items}</AppText> : null}
      {amount ? <AppText variant="captionStrong">{amount}</AppText> : null}
      <AppText color={stage.tone === 'danger' ? 'danger' : 'text'}>{stage.detail}</AppText>
      {row.canWithdraw ? <WithdrawButton orderNumber={orderNumber} row={row} onWithdrawn={onChanged} /> : null}
    </View>
  );
}

/** Withdraws the customer's own request after a second tap. A lost answer is retried with the same key. */
function WithdrawButton({ orderNumber, row, onWithdrawn }: { orderNumber: string; row: CustomerReturn; onWithdrawn: () => void }) {
  const { state, expireSession } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // One key per withdrawal: a retry after an unconfirmed answer is recognised as the same request.
  const requestId = useRef<string | null>(null);

  if (state.status !== 'signedIn') return null;
  const token = state.token;

  const withdraw = async () => {
    if (busy) return;
    requestId.current ??= newRequestId();
    setBusy(true);
    setError('');
    try {
      await withdrawReturnRequest(token, orderNumber, row.id, requestId.current);
      requestId.current = null;
      onWithdrawn();
    } catch (failure) {
      const apiError = toApiError(failure);
      if (apiError.status === 401) await expireSession(token);
      if (!apiError.isOutcomeUnknown) requestId.current = null;
      setError(
        apiError.isOutcomeUnknown
          ? 'We could not confirm the withdrawal. Try again: the same request is sent, so nothing happens twice.'
          : apiError.code === 'RETURN_CANNOT_BE_WITHDRAWN'
            ? `${apiError.message} Pull down to refresh.`
            : apiError.message
      );
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return <PrimaryButton title="Withdraw request" variant="secondary" onPress={() => setConfirming(true)} />;
  }
  return (
    <View style={styles.block}>
      <AppText color="textSecondary">Withdraw this return request? You can send a new one while returns are open.</AppText>
      <View style={styles.row}>
        <View style={styles.grow}>
          <PrimaryButton title="Keep it" variant="secondary" disabled={busy} onPress={() => { setConfirming(false); setError(''); }} />
        </View>
        <View style={styles.grow}>
          <PrimaryButton title="Yes, withdraw" variant="danger" loading={busy} onPress={() => void withdraw()} />
        </View>
      </View>
      {error ? (
        <AppText color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.two,
  },
  case: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  caseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
  },
});
