import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { TextLink } from '@/components/ui/text-link';
import { useAuth } from '@/features/auth/auth-context';
import { ItemRow, NextSteps, ReasonFields, RequestForm, requestStyles } from '@/features/returns/components/request-form';
import { asChoices, FAULT_OPTIONS, itemName, refundInstead, replaceableNote } from '@/features/returns/replacement-model';
import { changeQuantity, checkDraft, chosenItems, fieldMessage, type Selection } from '@/features/returns/return-request-model';
import { useSafeRequest } from '@/features/returns/use-safe-request';
import { useApiData } from '@/hooks/use-api-data';
import { type ApiError, toApiError } from '@/services/api/api-error';
import { createReplacementRequest, fetchOrderReplacements } from '@/services/api/replacements-api';
import type { FaultReason, OrderReplacements, Replacement, ReplacementRequestBody } from '@/types/returns';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

const WORDS = { noItem: 'Choose at least one item to replace.', noReason: 'Choose what is wrong with it.' };

/** Asks the shop for a good item in place of a faulty one. Nothing is saved on the phone. */
export function ReplacementRequestScreen() {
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
        title="Sign in to replace an item"
        message="Replacements can be requested for orders placed with your DoorKart account."
        actionLabel="Sign in"
        onAction={() => router.push('/sign-in')}
      />
    );
  } else {
    body = <Loader key={`${state.account.id}:${orderNumber}`} accountId={state.account.id} token={state.token} orderNumber={orderNumber} />;
  }

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title: 'Replace an item' }} />
      {body}
    </Screen>
  );
}

function Loader({ accountId, token, orderNumber }: { accountId: string; token: string; orderNumber: string }) {
  const router = useRouter();
  const { expireSession } = useAuth();
  const replacements = useApiData(`replacement-request:${accountId}:${orderNumber}`, async (signal) => {
    try {
      return await fetchOrderReplacements(token, orderNumber, signal);
    } catch (error) {
      if (toApiError(error).status === 401) await expireSession(token);
      throw error;
    }
  });

  if (replacements.status === 'loading') return <LoadingState />;
  if (replacements.status === 'error') {
    if (replacements.error.code === 'ORDER_NOT_FOUND') {
      return <EmptyState icon="orders" title="Order not found" message="Replacements can only be requested for your own orders." actionLabel="Back" onAction={() => router.back()} />;
    }
    return <ErrorState error={replacements.error} onRetry={replacements.reload} />;
  }
  if (!replacements.data.canRequest) {
    return (
      <EmptyState
        icon="info"
        title={replacements.data.blockedReason === 'CASE_OPEN' ? 'Something is already in progress' : 'Replacements are not available'}
        message={replacements.data.message ?? 'Nothing in this order can be replaced from the app. Please call the shop if something is wrong.'}
        actionLabel="Back to the order"
        onAction={() => router.back()}
      />
    );
  }
  return <ReplacementForm token={token} options={replacements.data} />;
}

function describeFailure(error: ApiError): string {
  if (error.code === 'VALIDATION_ERROR') {
    const details = fieldMessage(error.details, 'details');
    return details ? `Details: ${details}.` : error.message;
  }
  if (error.code === 'IDEMPOTENCY_CONFLICT') return 'This request could not be sent. Please try again.';
  if (error.code === 'RETURN_NOT_ALLOWED') return 'Some of these items can no longer be replaced. Go back and open the order again.';
  return error.message;
}

function ReplacementForm({ token, options }: { token: string; options: OrderReplacements }) {
  const { orderNumber, items } = options;
  const router = useRouter();
  const [selection, setSelection] = useState<Selection>({});
  const [reason, setReason] = useState<FaultReason | null>(null);
  const [details, setDetails] = useState('');
  const request = useSafeRequest<Omit<ReplacementRequestBody, 'clientRequestId'>, Replacement>({
    token, describeFailure, send: (body) => createReplacementRequest(token, orderNumber, body),
  });

  if (request.sent) return <RequestSent request={request.sent} onDone={() => router.back()} />;

  const choices = asChoices(items);
  const money = refundInstead(items, chosenItems(selection, choices).map((item) => item.orderItemId));

  return (
    <RequestForm
      submitTitle="Send replacement request"
      request={request}
      onSubmit={() => void request.submit(() => checkDraft({ selection, items: choices, reason, details }, WORDS))}>
      <View style={requestStyles.block}>
        <AppText variant="heading">Order {orderNumber}</AppText>
        <AppText color="textSecondary">For an item that is broken, wrong or incomplete. A replacement costs nothing.</AppText>
      </View>

      <SectionCard title="Which item is faulty?">
        {items.map((item, index) => (
          <ItemRow
            key={item.orderItemId}
            name={itemName(item)}
            note={replaceableNote(item)}
            available={item.replaceableQuantity}
            quantity={selection[item.orderItemId] ?? 0}
            disabled={request.frozen}
            onChange={(delta) => setSelection((current) => changeQuantity(current, choices[index]!, delta))}
          />
        ))}
      </SectionCard>

      <ReasonFields title="What is wrong with it?" options={FAULT_OPTIONS} reason={reason} onReason={setReason} details={details} onDetails={setDetails} disabled={request.frozen} />

      <SectionCard title="Want your money back instead?">
        {money === 'RETURN' ? (
          <>
            <AppText>You can ask for a refund with a return, instead of a replacement.</AppText>
            <TextLink title="Return for a refund" disabled={request.frozen} onPress={() => router.replace({ pathname: '/return-request/[id]', params: { id: orderNumber } })} />
          </>
        ) : (
          <>
            <AppText>For a faulty item you can always ask the shop for a refund. Please call them.</AppText>
            <TextLink title="Call the shop" onPress={() => router.push('/help')} />
          </>
        )}
      </SectionCard>

      <NextSteps
        steps={[
          'The shop reviews your request and may call you.',
          'The shop brings a good one to the address of this order and takes the faulty one back. Sometimes it is collected and checked first.',
          'There is nothing to pay. Until then, keep the faulty item with everything that came with it.',
        ]}
      />
    </RequestForm>
  );
}

function RequestSent({ request, onDone }: { request: Replacement; onDone: () => void }) {
  return (
    <ScrollView contentContainerStyle={requestStyles.content}>
      <EmptyState
        icon="success"
        title="Replacement requested"
        message={`Your request ${request.reference} was sent. The shop will review it and may call you. You can follow it on the order.`}
      />
      <SectionCard title="Your request">
        {request.items.map((item) => (
          <AppText key={item.orderItemId}>
            {itemName(item)} × {item.quantity}
          </AppText>
        ))}
        <AppText variant="caption" color="textSecondary">
          Please keep the faulty item with everything that came with it.
        </AppText>
      </SectionCard>
      <PrimaryButton title="Back to the order" onPress={onDone} />
    </ScrollView>
  );
}
