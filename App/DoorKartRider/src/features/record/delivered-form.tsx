import { useState } from 'react';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { ReasonPicker } from '@/components/ui/reason-picker';
import { SectionCard } from '@/components/ui/section-card';
import { Strings } from '@/constants/strings';
import { ConfirmStep } from '@/features/record/confirm-step';
import { cashCollected, type CashChoice, deliveredDraft, deliveredSteps } from '@/features/record/record-model';
import { showsCashWarning } from '@/features/today/today-model';
import type { Delivery } from '@/types/rider';
import { formatCurrency } from '@/utils/money';

/** Delivered: the cash first, when there is any to collect, then one last look. */
export function DeliveredForm({ delivery, onSaved }: { delivery: Delivery; onSaved: (id: string) => void }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [choice, setChoice] = useState<CashChoice>('full');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const due = delivery.amountDuePaise;
  const steps = deliveredSteps(delivery);
  const cash = cashCollected(due, choice, typed);

  if (steps[stepIndex] !== 'cash' && cash.ok) {
    const left = due - cash.value;
    return (
      <ConfirmStep
        customerName={delivery.customerName}
        amount={due > 0 ? { label: Strings.record.cashLabel, value: formatCurrency(cash.value) } : undefined}
        note={due <= 0 ? Strings.delivery.nothingDue : left > 0 ? Strings.record.staysDue(formatCurrency(left)) : undefined}
        title={cash.value > 0 ? Strings.record.confirmDelivered(formatCurrency(cash.value)) : Strings.record.confirmDeliveredNoCash}
        draft={deliveredDraft(delivery, cash.value)}
        onSaved={onSaved}
        onChange={stepIndex > 0 ? () => setStepIndex(stepIndex - 1) : undefined}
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
      <PrimaryButton title={Strings.record.next} onPress={() => (cash.ok ? setStepIndex(stepIndex + 1) : setError(cash.message))} />
    </>
  );
}
