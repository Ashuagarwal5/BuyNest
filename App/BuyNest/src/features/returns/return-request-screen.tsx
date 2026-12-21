import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { FormField } from '@/components/ui/form-field';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { QuantitySelector } from '@/components/ui/quantity-selector';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { TextLink } from '@/components/ui/text-link';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import {
  changeQuantity, checkDraft, chosenItems, DETAILS_MAX, fieldMessage, formatShopDay, itemsFromKey, newRequestId,
  REASON_OPTIONS, selectAll, selectionKey, type Selection,
} from '@/features/returns/return-request-model';
import { type ApiData, useApiData } from '@/hooks/use-api-data';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useTheme } from '@/hooks/use-theme';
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
  const theme = useTheme();
  const { expireSession } = useAuth();
  const [selection, setSelection] = useState<Selection>({});
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Set while an answer is unconfirmed: the form is frozen and a retry sends exactly the same request.
  const [uncertain, setUncertain] = useState(false);
  const [sent, setSent] = useState<CustomerReturn | null>(null);
  const pending = useRef<ReturnRequestBody | null>(null);
  const inFlight = useRef(false);

  const chosen = chosenItems(selection, eligibility.items);
  const key = selectionKey(chosen);
  const settledKey = useDebouncedValue(key, 350);
  const quote = useApiData(`return-quote:${accountId}:${orderNumber}:${settledKey}`, (signal) =>
    settledKey === '' ? Promise.resolve(null) : quoteReturn(token, orderNumber, itemsFromKey(settledKey), signal)
  );

  if (sent) return <RequestSent request={sent} onDone={() => router.back()} />;

  const frozen = busy || uncertain;
  const returnable = eligibility.items.filter((item) => item.returnableQuantity > 0);

  const submit = async () => {
    if (inFlight.current) return;
    if (!pending.current) {
      const check = checkDraft({ selection, items: eligibility.items, reason, details });
      if (!check.ok) {
        setError(check.message);
        return;
      }
      pending.current = { clientRequestId: newRequestId(), ...check.body };
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const created = await createReturnRequest(token, orderNumber, pending.current);
      pending.current = null;
      setUncertain(false);
      setSent(created);
    } catch (failure) {
      const apiError = toApiError(failure);
      if (apiError.status === 401) await expireSession(token);
      if (apiError.isOutcomeUnknown) {
        setUncertain(true);
        setError('We could not confirm that your request reached the shop. Try again: the same request is sent, so it can never be sent twice.');
      } else {
        pending.current = null;
        setUncertain(false);
        setError(describeFailure(apiError));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.block}>
          <AppText variant="heading">Order {orderNumber}</AppText>
          {eligibility.lastDay ? (
            <AppText variant="caption" color="textSecondary">
              Returns are open until {formatShopDay(eligibility.lastDay)}.
            </AppText>
          ) : null}
        </View>

        <SectionCard title="What do you want to return?">
          {returnable.length > 1 ? (
            <TextLink title="Return everything" disabled={frozen} onPress={() => setSelection(selectAll(eligibility.items))} />
          ) : null}
          {eligibility.items.map((item) => (
            <ItemRow
              key={item.orderItemId}
              item={item}
              quantity={selection[item.orderItemId] ?? 0}
              disabled={frozen}
              onChange={(delta) => setSelection((current) => changeQuantity(current, item, delta))}
            />
          ))}
        </SectionCard>

        <SectionCard title="Why are you returning it?">
          <View accessibilityRole="radiogroup" style={styles.reasons}>
            {REASON_OPTIONS.map((option) => {
              const checked = reason === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked, disabled: frozen }}
                  disabled={frozen}
                  onPress={() => setReason(option.value)}
                  style={[
                    styles.reason,
                    { borderColor: checked ? theme.primary : theme.border, backgroundColor: checked ? theme.primarySoft : theme.background },
                  ]}>
                  <AppText variant={checked ? 'bodyStrong' : 'body'} color={checked ? 'primary' : 'text'}>
                    {option.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          <FormField
            label="Details"
            optional={reason !== 'OTHER'}
            value={details}
            onChangeText={setDetails}
            editable={!frozen}
            multiline
            maxLength={DETAILS_MAX}
            textAlignVertical="top"
            style={styles.details}
            placeholder={reason === 'OTHER' ? 'Tell the shop what is wrong' : 'Anything the shop should know'}
            hint={`${details.length} / ${DETAILS_MAX} characters. Plain text, no links.`}
          />
        </SectionCard>

        <SectionCard title="Your refund">
          <RefundEstimate chosenCount={chosen.length} settling={settledKey !== key} quote={quote} />
        </SectionCard>

        <SectionCard title="What happens next">
          <Step number={1} text="The shop reviews your request and may call you." />
          <Step number={2} text="Someone from the shop picks the items up from your delivery address." />
          <Step number={3} text="You get your refund in cash: at pickup, or after the shop checks the items." />
          <AppText variant="caption" color="textSecondary">
            You can withdraw the request until the shop decides.
          </AppText>
        </SectionCard>

        {error ? (
          <AppText color="danger" accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
        <PrimaryButton title={uncertain ? 'Try again' : 'Send return request'} loading={busy} onPress={() => void submit()} />
        {uncertain && !busy ? (
          <TextLink
            title="Change the request"
            onPress={() => {
              // A request that did arrive keeps its order's one open return, so a changed one cannot add a second.
              pending.current = null;
              setUncertain(false);
              setError('');
            }}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ItemRow({ item, quantity, disabled, onChange }: { item: ReturnableItem; quantity: number; disabled: boolean; onChange: (delta: number) => void }) {
  const name = `${item.productName}${item.packLabel ? ` - ${item.packLabel}` : ''}`;
  const returnBy = item.lastDay ? ` · return by ${formatShopDay(item.lastDay)}` : '';
  const note = !item.isReturnable
    ? 'This item cannot be returned from the app. If it arrived damaged or wrong, please call the shop.'
    : item.returnableQuantity === 0
      ? item.alreadyReturnedQuantity >= item.purchasedQuantity || !item.lastDay
        ? 'Already returned.'
        : `The time to return this ended on ${formatShopDay(item.lastDay)}. If something is wrong, please call the shop.`
      : item.alreadyReturnedQuantity > 0
        ? `${item.alreadyReturnedQuantity} already returned, ${item.returnableQuantity} left${returnBy}.`
        : `${formatCurrency(item.unitPrice)} each · you bought ${item.purchasedQuantity}${returnBy}`;
  return (
    <View style={styles.item}>
      <View style={styles.grow}>
        <AppText variant="bodyStrong" color={item.returnableQuantity > 0 ? 'text' : 'textSecondary'}>
          {name}
        </AppText>
        <AppText variant="caption" color="textSecondary">
          {note}
        </AppText>
      </View>
      {item.returnableQuantity > 0 ? (
        <QuantitySelector
          size="small"
          quantity={quantity}
          canDecrement={!disabled && quantity > 0}
          canIncrement={!disabled && quantity < item.returnableQuantity}
          onDecrement={() => onChange(-1)}
          onIncrement={() => onChange(1)}
        />
      ) : null}
    </View>
  );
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
      <View style={styles.block}>
        <AppText color="danger">Could not work out the refund. {quote.error.message}</AppText>
        <TextLink title="Try again" onPress={quote.reload} />
      </View>
    );
  }
  if (!quote.data) return null;
  const { items, delivery, refund, limitedByPaid } = quote.data;
  return (
    <View style={styles.block}>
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

function Step({ number, text }: { number: number; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.step}>
      <View style={[styles.stepNumber, { backgroundColor: theme.primarySoft }]}>
        <AppText variant="captionStrong" color="primary">
          {number}
        </AppText>
      </View>
      <AppText style={styles.grow}>{text}</AppText>
    </View>
  );
}

function RequestSent({ request, onDone }: { request: CustomerReturn; onDone: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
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
  flex: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  block: {
    gap: Spacing.two,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
  },
  reasons: {
    gap: Spacing.two,
  },
  reason: {
    minHeight: MinTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.medium,
    borderWidth: 1,
  },
  details: {
    minHeight: 96,
  },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
