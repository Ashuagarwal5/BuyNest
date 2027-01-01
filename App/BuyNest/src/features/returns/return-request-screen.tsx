import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { TextLink } from '@/components/ui/text-link';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { ItemRow, NextSteps, ReasonFields, RequestForm, requestStyles } from '@/features/returns/components/request-form';
import {
  changeQuantity, checkDraft, chosenItems, fieldMessage, formatShopDay, itemsFromKey, REASON_OPTIONS, selectAll, selectionKey, type Selection,
} from '@/features/returns/return-request-model';
import { useSafeRequest } from '@/features/returns/use-safe-request';
import { type ApiData, useApiData } from '@/hooks/use-api-data';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { type ApiError, toApiError } from '@/services/api/api-error';
import { createReturnRequest, fetchOrderReturns, quoteReturn } from '@/services/api/returns-api';
import type { CustomerReturn, RefundQuote, ReturnableItem, ReturnEligibility, ReturnReason, ReturnRequestBody } from '@/types/returns';
import { formatCurrency } from '@/utils/money';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;
const TITLE = 'Return items';

/** Asks the shop to take items of a delivered order back for a refund. Nothing is saved on the phone. */
export function ReturnRequestScreen() {
  const { id: orderNumber } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { state, retrySession } = useAuth();

  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'error') body = <ErrorState error={state.error} onRetry={retrySession} />;
  else if (state.status === 'signedOut') {
    body = (
      <EmptyState
        icon="account"
        title="Sign in to return items"
        message="Returns can be requested for orders placed with your DoorKart account."
        actionLabel="Sign in"
        onAction={() => router.push('/sign-in')}
      />
    );
  } else {
    body = <ReturnRequestLoader key={`${state.account.id}:${orderNumber}`} accountId={state.account.id} token={state.token} orderNumber={orderNumber} />;
  }

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title: TITLE }} />
      {body}
    </Screen>
  );
}

function ReturnRequestLoader({ accountId, token, orderNumber }: { accountId: string; token: string; orderNumber: string }) {
  const router = useRouter();
  const { expireSession } = useAuth();
  const returns = useApiData(`return-request:${accountId}:${orderNumber}`, async (signal) => {
    try {
      return await fetchOrderReturns(token, orderNumber, signal);
    } catch (error) {
      if (toApiError(error).status === 401) await expireSession(token);
      throw error;
    }
  });

  if (returns.status === 'loading') return <LoadingState />;
  if (returns.status === 'error') {
    if (returns.error.code === 'ORDER_NOT_FOUND') {
      return <EmptyState icon="orders" title="Order not found" message="Returns can only be requested for your own orders." actionLabel="Back" onAction={() => router.back()} />;
    }
    return <ErrorState error={returns.error} onRetry={returns.reload} />;
  }
  const { eligibility } = returns.data;
  if (!eligibility.canRequest) {
    return (
      <EmptyState
        icon="info"
        title={eligibility.blockedReason === 'RETURN_OPEN' ? 'A return is already in progress' : 'Returns are not available'}
        message={eligibility.message ?? 'This order cannot be returned from the app.'}
        actionLabel="Back to the order"
        onAction={() => router.back()}
      />
    );
  }
  return <ReturnRequestForm accountId={accountId} token={token} orderNumber={orderNumber} eligibility={eligibility} />;
}

function describeFailure(error: ApiError): string {
  switch (error.code) {
    case 'VALIDATION_ERROR': {
      const details = fieldMessage(error.details, 'details');
      return details ? `Details: ${details}.` : error.message;
    }
    case 'IDEMPOTENCY_CONFLICT':
      return 'This request could not be sent. Please try again.';
    case 'RETURN_NOT_ALLOWED':
      return 'Some of these items can no longer be returned. Go back and open the order again.';
    default:
      return error.message;
  }
}

function ReturnRequestForm(props: { accountId: string; token: string; orderNumber: string; eligibility: ReturnEligibility }) {
  const { accountId, token, orderNumber, eligibility } = props;
  const router = useRouter();
  const [selection, setSelection] = useState<Selection>({});
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [details, setDetails] = useState('');
  const request = useSafeRequest<Omit<ReturnRequestBody, 'clientRequestId'>, CustomerReturn>({
    token, describeFailure, send: (body) => createReturnRequest(token, orderNumber, body),
  });

  const chosen = chosenItems(selection, eligibility.items);
  const key = selectionKey(chosen);
  const settledKey = useDebouncedValue(key, 350);
  const quote = useApiData(`return-quote:${accountId}:${orderNumber}:${settledKey}`, (signal) =>
    settledKey === '' ? Promise.resolve(null) : quoteReturn(token, orderNumber, itemsFromKey(settledKey), signal)
  );

  if (request.sent) return <RequestSent request={request.sent} onDone={() => router.back()} />;

  const returnable = eligibility.items.filter((item) => item.returnableQuantity > 0);

  return (
    <RequestForm
      submitTitle="Send return request"
      request={request}
      onSubmit={() => void request.submit(() => checkDraft({ selection, items: eligibility.items, reason, details }))}>
      <View style={requestStyles.block}>
        <AppText variant="heading">Order {orderNumber}</AppText>
        {eligibility.lastDay ? (
          <AppText variant="caption" color="textSecondary">
            Returns are open until {formatShopDay(eligibility.lastDay)}.
          </AppText>
        ) : null}
      </View>

      <SectionCard title="What do you want to return?">
        {returnable.length > 1 ? (
          <TextLink title="Return everything" disabled={request.frozen} onPress={() => setSelection(selectAll(eligibility.items))} />
        ) : null}
        {eligibility.items.map((item) => (
          <ItemRow
            key={item.orderItemId}
            name={`${item.productName}${item.packLabel ? ` - ${item.packLabel}` : ''}`}
            note={returnableNote(item)}
            available={item.returnableQuantity}
            quantity={selection[item.orderItemId] ?? 0}
            disabled={request.frozen}
            onChange={(delta) => setSelection((current) => changeQuantity(current, item, delta))}
          />
        ))}
      </SectionCard>

      <ReasonFields title="Why are you returning it?" options={REASON_OPTIONS} reason={reason} onReason={setReason} details={details} onDetails={setDetails} disabled={request.frozen} />

      <SectionCard title="Your refund">
        <RefundEstimate chosenCount={chosen.length} settling={settledKey !== key} quote={quote} />
      </SectionCard>

      <NextSteps
        steps={[
          'The shop reviews your request and may call you.',
          'Someone from the shop picks the items up from your delivery address.',
          'You get your refund in cash: at pickup, or after the shop checks the items.',
        ]}
      />
    </RequestForm>
  );
}

function returnableNote(item: ReturnableItem): string {
  const returnBy = item.lastDay ? ` · return by ${formatShopDay(item.lastDay)}` : '';
  if (!item.isReturnable) return 'This item cannot be returned from the app. If it arrived damaged or wrong, please call the shop.';
  if (item.returnableQuantity === 0) {
    return item.alreadyReturnedQuantity >= item.purchasedQuantity || !item.lastDay
      ? 'Already returned.'
      : `The time to return this ended on ${formatShopDay(item.lastDay)}. If something is wrong, please call the shop.`;
  }
  return item.alreadyReturnedQuantity > 0
    ? `${item.alreadyReturnedQuantity} already returned, ${item.returnableQuantity} left${returnBy}.`
    : `${formatCurrency(item.unitPrice)} each · you bought ${item.purchasedQuantity}${returnBy}`;
}

type QuoteData = ApiData<RefundQuote | null>;

function RefundEstimate({ chosenCount, settling, quote }: { chosenCount: number; settling: boolean; quote: QuoteData }) {
  if (chosenCount === 0) {
    return <AppText color="textSecondary">Choose items to see your refund.</AppText>;
  }
  if (settling || quote.status === 'loading') {
    return <AppText color="textSecondary">Working out your refund…</AppText>;
  }
  if (quote.status === 'error') {
    return (
      <View style={requestStyles.block}>
        <AppText color="danger">Could not work out the refund. {quote.error.message}</AppText>
        <TextLink title="Try again" onPress={quote.reload} />
      </View>
    );
  }
  if (!quote.data) return null;
  const { items, delivery, refund, limitedByPaid } = quote.data;
  return (
    <View style={requestStyles.block}>
      <Line label="Items" value={formatCurrency(items)} />
      {delivery > 0 ? <Line label="Delivery charge" value={formatCurrency(delivery)} /> : null}
      <Line label="Refund" value={formatCurrency(refund)} strong />
      {limitedByPaid ? (
        <AppText variant="caption" color="textSecondary">
          Limited to what is left of your payment after earlier refunds on this order.
        </AppText>
      ) : null}
      <AppText variant="caption" color="textSecondary">
        Worked out from what you paid. The shop confirms the final amount after checking the items.
      </AppText>
    </View>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <AppText variant={strong ? 'bodyStrong' : 'body'}>{label}</AppText>
      <AppText variant={strong ? 'bodyStrong' : 'body'}>{value}</AppText>
    </View>
  );
}

function RequestSent({ request, onDone }: { request: CustomerReturn; onDone: () => void }) {
  return (
    <ScrollView contentContainerStyle={requestStyles.content}>
      <EmptyState
        icon="success"
        title="Return requested"
        message={`Your request ${request.reference} was sent. The shop will review it and may call you. You can follow it on the order.`}
      />
      <SectionCard title="Your request">
        {request.items.map((item) => (
          <AppText key={item.orderItemId}>
            {item.productName}
            {item.packLabel ? ` - ${item.packLabel}` : ''} × {item.quantity}
          </AppText>
        ))}
        <Line label="Refund asked" value={formatCurrency(request.requestedAmount)} strong />
        <AppText variant="caption" color="textSecondary">
          The shop confirms the final amount after checking the items.
        </AppText>
      </SectionCard>
      <PrimaryButton title="Back to the order" onPress={onDone} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
});
