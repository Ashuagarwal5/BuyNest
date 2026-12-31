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
import { CodeStep } from '@/features/record/code-step';
import { ConfirmStep } from '@/features/record/confirm-step';
import { type CheckedCode, type DeliveredStep, deliveredSteps, isCodeDone, isSwap, latestVerification, openBoxItems } from '@/features/record/door-model';
import { cashCollected, type RecordAction, type SwapFailedReason, type CashChoice, deliveredDraft, swappedDraft } from '@/features/record/record-model';
import { useToday } from '@/features/today/today-context';
import { showsCashWarning } from '@/features/today/today-model';
import type { Delivery, Verification } from '@/types/rider';
import { formatCurrency } from '@/utils/money';

/**
 * Delivered or Swap completed, in the order things happen at the door: the customer's code, the look at open-box items,
 * the faulty item of a swap, the cash, then one last look. The screen shows the first step that is not done, so when something changes meanwhile (the shop
 * helped, a refund made the code void), the rider is at the right one again.
 */
export function DeliveredForm({ delivery, onSaved }: { delivery: Delivery; onSaved: (id: string) => void }) {
  const router = useRouter();
  const today = useToday();
  const [checked, setChecked] = useState<CheckedCode | null>(null);
  const [isCodeSkipped, setIsCodeSkipped] = useState(false);
  const [areItemsAccepted, setAreItemsAccepted] = useState(false);
  const [isOldItemCollected, setIsOldItemCollected] = useState(false);
  const [isCashDone, setIsCashDone] = useState(false);
  const [choice, setChoice] = useState<CashChoice>('full');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const due = delivery.amountDuePaise;
  const cash = cashCollected(due, choice, typed);
  const verification = latestVerification(delivery.verification, today.status === 'success' ? today.loadedAt : 0, checked);
  const steps = deliveredSteps({ ...delivery, verification });
  const isDone: Record<DeliveredStep, boolean> = {
    code: isCodeDone(verification, isCodeSkipped), openBox: areItemsAccepted, collect: isOldItemCollected, cash: isCashDone && cash.ok, confirm: false,
  };
  const step = steps.find((entry) => !isDone[entry]);
  const isSwapping = isSwap(delivery);
  const goTo = (action: RecordAction, reason?: SwapFailedReason) =>
    router.replace({ pathname: '/record/[action]/[id]', params: { action, id: delivery.id, ...(reason ? { reason } : {}) } });

  if (step === 'code' && verification) {
    return (
      <CodeStep
        delivery={delivery}
        verification={verification}
        onAnswer={(answer) => setChecked({ verification: answer, at: Date.now() })}
        onSkip={() => setIsCodeSkipped(true)}
      />
    );
  }

  if (step === 'openBox') {
    return (
      <>
        <Notice tone="info">{isSwapping ? Strings.swap.lookFirst : Strings.door.lookFirst}</Notice>
        <ItemsCard title={Strings.door.itemsRow} items={openBoxItems(delivery)} />
        <PrimaryButton title={Strings.door.accept} onPress={() => setAreItemsAccepted(true)} />
        <PrimaryButton title={Strings.door.refuse} variant="danger" onPress={() => goTo('refused')} />
      </>
    );
  }

  if (step === 'collect' && delivery.replacement) {
    return (
      <>
        <Notice tone="info">{Strings.swap.checkFirst}</Notice>
        <ItemsCard title={Strings.swap.collect} items={delivery.replacement.collect} />
        <PrimaryButton title={Strings.swap.haveAll} onPress={() => setIsOldItemCollected(true)} />
        <PrimaryButton title={Strings.swap.notAll} variant="danger" onPress={() => goTo('failed', 'FAULTY_ITEM_KEPT')} />
      </>
    );
  }

  if (step !== 'cash' && cash.ok) {
    const left = due - cash.value;
    // Back to the last step with something to choose. A code that was right is not one; going on without one is.
    const back = steps.includes('cash') ? () => setIsCashDone(false)
      : isSwapping ? () => setIsOldItemCollected(false)
      : steps.includes('openBox') ? () => setAreItemsAccepted(false)
        : verification && verification.state !== 'VERIFIED' ? () => setIsCodeSkipped(false) : undefined;
    return (
      <ConfirmStep
        customerName={delivery.customerName}
        amount={due > 0 ? { label: Strings.record.cashLabel, value: formatCurrency(cash.value) } : undefined}
        rows={[
          ...(verification ? [{ label: Strings.door.codeRow, value: codeResult(verification) }] : []),
          ...(steps.includes('openBox') ? [{ label: Strings.door.itemsRow, value: Strings.door.itemsAccepted }] : []),
          ...(isSwapping ? [{ label: Strings.swap.faultyItem, value: Strings.swap.collected }] : []),
        ]}
        note={delivery.replacement ? Strings.swap.nothingToPay : due <= 0 ? Strings.delivery.nothingDue : left > 0 ? Strings.record.staysDue(formatCurrency(left)) : undefined}
        title={isSwapping ? Strings.swap.confirm : cash.value > 0 ? Strings.record.confirmDelivered(formatCurrency(cash.value)) : Strings.record.confirmDeliveredNoCash}
        draft={isSwapping ? swappedDraft(delivery) : deliveredDraft(delivery, cash.value)}
        onSaved={onSaved}
        onChange={back}
      />
    );
  }

  const less = choice === 'less' && cash.ok && cash.value < due ? due - cash.value : 0;
  return (
    <>
      {showsCashWarning(delivery) ? <Notice tone="danger">{Strings.notices.cashRisk}</Notice> : null}
      <SectionCard title={Strings.record.collectTitle}>
        <ReasonPicker
          label={Strings.record.collectTitle}
          options={[
            { code: 'full', text: Strings.record.collectedAll(formatCurrency(due)) },
            { code: 'less', text: Strings.record.collectedLess },
          ]}
          value={choice}
          onChange={(next) => {
            setChoice(next);
            setError(undefined);
          }}
        />
        {choice === 'less' ? (
          <FormField
            label={Strings.record.cashLabel}
            prefix="₹"
            keyboardType="decimal-pad"
            value={typed}
            maxLength={10}
            error={error}
            hint={less > 0 ? Strings.record.staysDue(formatCurrency(less)) : undefined}
            onChangeText={(text) => {
              setTyped(text);
              setError(undefined);
            }}
          />
        ) : null}
        <AppText variant="caption" color="textSecondary">{Strings.record.upi}</AppText>
      </SectionCard>
      <PrimaryButton title={Strings.record.next} onPress={() => (cash.ok ? setIsCashDone(true) : setError(cash.message))} />
    </>
  );
}

function codeResult({ state, verifiedBy }: Verification): string {
  if (state !== 'VERIFIED') return Strings.door.codeSkipped;
  return verifiedBy === 'SHOP_ASSISTED' ? Strings.door.codeByShop : Strings.door.codeRight;
}
