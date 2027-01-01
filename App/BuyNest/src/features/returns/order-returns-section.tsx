import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { TextLink } from '@/components/ui/text-link';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { ConfirmedAction } from '@/features/returns/components/confirmed-action';
import { describeReplacement, FAULT_LABEL, itemName } from '@/features/returns/replacement-model';
import { describeReturn, formatShopDay, REASON_LABEL, type ReturnStage } from '@/features/returns/return-request-model';
import { type ApiData, useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { toApiError } from '@/services/api/api-error';
import { acceptReplacementRefund, fetchOrderReplacements, withdrawReplacementRequest } from '@/services/api/replacements-api';
import { fetchOrderReturns, withdrawReturnRequest } from '@/services/api/returns-api';
import type { CustomerReturn, OrderReplacements, OrderReturns, Replacement } from '@/types/returns';
import { formatDateTime } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

/** `replacements` is null on a server from before replacements. */
export type OrderReturnsData = ApiData<{ returns: OrderReturns; replacements: OrderReplacements | null } | null>;

/**
 * The order's return and replacement options and cases, for a delivered order of the signed-in customer; null when
 * there is nothing to show (signed out, not delivered, or an order this account did not place). Loads again whenever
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
      const [returns, replacements] = await Promise.all([
        fetchOrderReturns(session.token, orderNumber, signal),
        fetchOrderReplacements(session.token, orderNumber, signal).catch((error: unknown) => {
          if (toApiError(error).code === 'ROUTE_NOT_FOUND') return null;
          throw error;
        }),
      ]);
      return { returns, replacements };
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) await expireSession(session.token);
      // A guest order, or one placed with another account: returns are not offered in the app.
      if (apiError.code === 'ORDER_NOT_FOUND') return null;
      throw apiError;
    }
  });
}

/** The returns part of the order screen: each case's progress, and the ways to start a new request. */
export function OrderReturnsSection({ orderNumber, returns: data }: { orderNumber: string; returns: OrderReturnsData }) {
  const router = useRouter();

  if (data.status === 'loading') {
    return (
      <SectionCard title="Returns">
        <AppText variant="caption" color="textSecondary">
          Checking returns for this order…
        </AppText>
      </SectionCard>
    );
  }
  if (data.status === 'error') {
    return (
      <SectionCard title="Returns">
        <AppText color="danger" accessibilityLiveRegion="polite">
          Could not check returns. {data.error.message}
        </AppText>
        <TextLink title="Try again" onPress={data.reload} />
      </SectionCard>
    );
  }
  if (!data.data) return null;

  const { returns, replacements } = data.data;
  const { eligibility } = returns;
  const canReplace = replacements?.canRequest === true;
  const cards = [
    ...returns.cases.map((row) => ({ createdAt: row.createdAt, card: <ReturnCaseCard key={row.id} orderNumber={orderNumber} row={row} onChanged={data.reload} /> })),
    ...(replacements?.cases ?? []).map((row) => ({ createdAt: row.createdAt, card: <ReplacementCard key={row.id} orderNumber={orderNumber} row={row} onChanged={data.reload} /> })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Why a new return cannot be sent, unless a case above already says it (an open one), nothing applies yet, or a
  // replacement can be asked for (its form says how to get money back instead).
  const blockedMessage =
    !eligibility.canRequest && !canReplace && eligibility.blockedReason !== 'RETURN_OPEN' && eligibility.blockedReason !== 'NOT_DELIVERED'
      ? eligibility.message
      : null;
  if (cards.length === 0 && !eligibility.canRequest && !canReplace && eligibility.blockedReason === 'NOT_DELIVERED') return null;

  return (
    <SectionCard title={canReplace || (replacements && replacements.cases.length > 0) ? 'Returns and replacements' : 'Returns'}>
      {cards.map(({ card }) => card)}

      {canReplace ? (
        <View style={styles.block}>
          <AppText variant="caption" color="textSecondary">
            Something broken, wrong or missing? The shop can send you a good one.
          </AppText>
          <PrimaryButton
            title="Replace a faulty item"
            variant={cards.length > 0 ? 'secondary' : 'primary'}
            onPress={() => router.push({ pathname: '/replacement-request/[id]', params: { id: orderNumber } })}
          />
        </View>
      ) : null}
      {eligibility.canRequest ? (
        <View style={styles.block}>
          {eligibility.lastDay ? (
            <AppText variant="caption" color="textSecondary">
              Returns are open until {formatShopDay(eligibility.lastDay)}.
            </AppText>
          ) : null}
          <PrimaryButton
            title="Return items"
            variant={cards.length > 0 || canReplace ? 'secondary' : 'primary'}
            onPress={() => router.push({ pathname: '/return-request/[id]', params: { id: orderNumber } })}
          />
        </View>
      ) : null}
      {replacements?.blockedReason === 'LIMIT_REACHED' ? (
        <AppText variant="caption" color="textSecondary">
          {replacements.message}
        </AppText>
      ) : null}
      {blockedMessage ? (
        <AppText variant="caption" color="textSecondary">
          {blockedMessage}
        </AppText>
      ) : null}

      <TextLink title="Questions? Call the shop" onPress={() => router.push('/help')} />
    </SectionCard>
  );
}

type CaseCardProps = {
  title: string;
  row: Pick<CustomerReturn, 'requestedBy' | 'createdAt'>;
  stage: ReturnStage;
  reason: string | null;
  items: string;
  amount?: string | null;
  children?: ReactNode;
};

/** One case: what it is, where it stands, and what the customer can do about it. */
function CaseCard({ title, row, stage, reason, items, amount, children }: CaseCardProps) {
  const theme = useTheme();
  return (
    <View style={[styles.case, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={styles.caseHeader}>
        <AppText variant="captionStrong">{title}</AppText>
        <StatusBadge label={stage.label} color={stage.tone} />
      </View>
      <AppText variant="caption" color="textSecondary">
        {row.requestedBy === 'CUSTOMER' ? `Requested ${formatDateTime(row.createdAt)}` : `Opened by the shop ${formatDateTime(row.createdAt)}`}
        {reason ? ` · ${reason}` : ''}
      </AppText>
      {items ? <AppText>{items}</AppText> : null}
      {amount ? <AppText variant="captionStrong">{amount}</AppText> : null}
      <AppText color={stage.tone === 'danger' ? 'danger' : 'text'}>{stage.detail}</AppText>
      {children}
    </View>
  );
}

function amountLine(row: CustomerReturn): string | null {
  if (row.refundPaid) return `Refund paid: ${formatCurrency(row.refundPaid)}`;
  if (row.status === 'REJECTED' || row.status === 'WITHDRAWN') return `Refund asked: ${formatCurrency(row.requestedAmount)}`;
  if (row.approvedAmount !== null) return row.approvedAmount > 0 ? `Refund approved: ${formatCurrency(row.approvedAmount)}` : 'No refund for this return';
  return row.requestedAmount > 0 ? `Refund asked: ${formatCurrency(row.requestedAmount)} (the shop confirms it after checking the items)` : null;
}

type CardProps<Row> = { orderNumber: string; row: Row; onChanged: () => void };

function ReturnCaseCard({ orderNumber, row, onChanged }: CardProps<CustomerReturn>) {
  return (
    <CaseCard
      title={`Return ${row.reference}`}
      row={row}
      stage={describeReturn(row)}
      reason={row.reason ? REASON_LABEL[row.reason] : null}
      items={row.items.map((item) => `${itemName(item)} × ${item.receivedQuantity ?? item.quantity}`).join(', ')}
      amount={amountLine(row)}>
      {row.canWithdraw ? (
        <ConfirmedAction
          title="Withdraw request"
          question="Withdraw this return request? You can send a new one while returns are open."
          keepTitle="Keep it"
          confirmTitle="Yes, withdraw"
          confirmVariant="danger"
          run={(token, requestId) => withdrawReturnRequest(token, orderNumber, row.id, requestId)}
          onDone={onChanged}
        />
      ) : null}
    </CaseCard>
  );
}

function ReplacementCard({ orderNumber, row, onChanged }: CardProps<Replacement>) {
  const router = useRouter();
  const { refundOffer, orderNumber: replacementOrder } = row;
  return (
    <CaseCard
      title={`Replacement ${row.reference}`}
      row={row}
      stage={describeReplacement(row)}
      reason={row.reason ? FAULT_LABEL[row.reason] : null}
      items={row.items.map((item) => `${itemName(item)} × ${item.quantity}`).join(', ')}>
      {refundOffer !== null ? (
        <>
          <AppText variant="bodyStrong">The shop offers you a refund of {formatCurrency(refundOffer)} instead.</AppText>
          <AppText variant="caption" color="textSecondary">You do not have to take it. If you do nothing, the shop goes on with the replacement.</AppText>
          <ConfirmedAction
            title={`Accept refund of ${formatCurrency(refundOffer)}`}
            variant="primary"
            question={`Take ${formatCurrency(refundOffer)} back instead of a replacement? The replacement is then cancelled. The shop still collects the faulty item, if it is with you, and checks it before paying you.`}
            keepTitle="Not now"
            confirmTitle="Yes, refund"
            run={(token, requestId) => acceptReplacementRefund(token, orderNumber, row.id, { requestId, amountPaise: refundOffer })}
            onDone={onChanged}
          />
        </>
      ) : null}
      {replacementOrder ? (
        <TextLink
          title={row.stage === 'ON_THE_WAY' ? 'Track your replacement' : 'See the replacement order'}
          onPress={() => router.push({ pathname: '/orders/[id]', params: { id: replacementOrder, from: orderNumber } })}
        />
      ) : null}
      {row.canWithdraw ? (
        <ConfirmedAction
          title="Withdraw request"
          question="Withdraw this replacement request? You can send a new one while there is still time."
          keepTitle="Keep it"
          confirmTitle="Yes, withdraw"
          confirmVariant="danger"
          run={(token, requestId) => withdrawReplacementRequest(token, orderNumber, row.id, requestId)}
          onDone={onChanged}
        />
      ) : null}
    </CaseCard>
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
});
