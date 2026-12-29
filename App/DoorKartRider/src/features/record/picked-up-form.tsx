import { useRouter } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { ReasonPicker } from '@/components/ui/reason-picker';
import { SectionCard } from '@/components/ui/section-card';
import { Strings } from '@/constants/strings';
import { ItemsCard } from '@/features/deliveries/items-card';
import { ConfirmStep } from '@/features/record/confirm-step';
import { EXTRA_MAX, type MissedReason, ownMoneyPaise, pickedUpDraft, RECEIPT_MAX, receiptNumber } from '@/features/record/record-model';
import type { Pickup } from '@/types/rider';
import { formatCurrency } from '@/utils/money';

/** Picked up: every item first, then the refund with its receipt when one is paid at the door, then one last look. */
export function PickedUpForm({ pickup, cashInHandPaise, onSaved }: { pickup: Pickup; cashInHandPaise: number; onSaved: (id: string) => void }) {
  const router = useRouter();
  const [areAllHere, setAreAllHere] = useState<'yes' | 'no' | null>(null);
  const [paysOwnMoney, setPaysOwnMoney] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [isChecking, setIsChecking] = useState(false);

  const refund = pickup.refundAtDoorPaise;
  const refundText = formatCurrency(refund);
  const ownMoney = ownMoneyPaise(refund, cashInHandPaise);
  const checkedReceipt = receiptNumber(receipt);
  // The cash in hand may change while the rider is here: a new shortage asks again.
  const mayPay = ownMoney === 0 || paysOwnMoney;
  const cannotPickUp = (reason: MissedReason) => router.replace({ pathname: '/record/[action]/[id]', params: { action: 'missed', id: pickup.id, reason } });

  if (isChecking && areAllHere === 'yes' && mayPay && (refund === 0 || checkedReceipt.ok)) {
    return (
      <ConfirmStep
        customerName={pickup.order.customerName}
        amount={refund > 0 ? { label: Strings.record.payTitle, value: refundText } : undefined}
        rows={refund > 0 && checkedReceipt.ok ? [{ label: Strings.record.receipt, value: checkedReceipt.value }] : []}
        note={refund === 0 ? (pickup.kind === 'RETURN_ONLY' ? Strings.pickup.returnOnly : Strings.pickup.noRefund) : undefined}
        title={refund > 0 ? Strings.record.confirmPickedUpPaid(refundText) : Strings.record.confirmPickedUp}
        draft={pickedUpDraft(pickup, checkedReceipt.ok ? checkedReceipt.value : '', note)}
        onSaved={onSaved}
        onChange={() => setIsChecking(false)}
      />
    );
  }

  return (
    <>
      <ItemsCard title={Strings.record.checkItems} items={pickup.items} />
      <SectionCard title={Strings.record.itemsQuestion}>
        <ReasonPicker
          label={Strings.record.itemsQuestion}
          options={[{ code: 'yes', text: Strings.record.itemsYes }, { code: 'no', text: Strings.record.itemsNo }]}
          value={areAllHere}
          onChange={setAreAllHere}
        />
      </SectionCard>

      {areAllHere === 'no' ? (
        <>
          <Notice tone="danger">{Strings.record.itemsWrong}</Notice>
          <PrimaryButton title={Strings.record.missed} onPress={() => cannotPickUp('ITEMS_NOT_MATCHING')} />
        </>
      ) : null}

      {areAllHere === 'yes' && !mayPay ? (
        // The shop's buttons are under this on every task screen.
        <>
          <Notice tone="danger">{Strings.record.notEnough(formatCurrency(Math.max(0, cashInHandPaise)), refundText)}</Notice>
          <PrimaryButton title={Strings.record.missed} onPress={() => cannotPickUp('NOT_ENOUGH_CASH')} />
          <PrimaryButton title={Strings.record.ownMoney(formatCurrency(ownMoney))} variant="danger" onPress={() => setPaysOwnMoney(true)} />
        </>
      ) : null}

      {areAllHere === 'yes' && mayPay ? (
        <>
          <SectionCard title={Strings.pickup.refund}>
            {refund > 0 ? (
              <>
                <AppText variant="heading" color="accentStrong">{Strings.pickup.refundDue(refundText)}</AppText>
                <FormField
                  label={Strings.record.receipt}
                  hint={Strings.record.receiptHint}
                  error={error}
                  value={receipt}
                  maxLength={RECEIPT_MAX}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  onChangeText={(text) => {
                    setReceipt(text);
                    setError(undefined);
                  }}
                />
              </>
            ) : (
              <AppText>{pickup.kind === 'RETURN_ONLY' ? Strings.pickup.returnOnly : Strings.pickup.noRefund}</AppText>
            )}
            <FormField label={Strings.record.pickupNote} optional value={note} maxLength={EXTRA_MAX} onChangeText={setNote} />
          </SectionCard>
          <PrimaryButton
            title={Strings.record.next}
            onPress={() => (refund > 0 && !checkedReceipt.ok ? setError(checkedReceipt.message) : setIsChecking(true))}
          />
        </>
      ) : null}
    </>
  );
}
