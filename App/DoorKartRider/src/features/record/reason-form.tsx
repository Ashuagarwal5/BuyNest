import { useState } from 'react';

import { FormField } from '@/components/ui/form-field';
import { PrimaryButton } from '@/components/ui/primary-button';
import { ReasonPicker } from '@/components/ui/reason-picker';
import { SectionCard } from '@/components/ui/section-card';
import { AppText } from '@/components/ui/app-text';
import { Strings } from '@/constants/strings';
import { ConfirmStep } from '@/features/record/confirm-step';
import { type Draft, EXTRA_MAX, type ReasonCode, reasonText } from '@/features/record/record-model';

type ReasonFormProps = {
  customerName: string;
  reasons: readonly { code: ReasonCode; text: string }[];
  /** Already picked, when the rider came from a screen that knows why. */
  initial?: ReasonCode;
  title: string;
  makeDraft: (reason: string) => Draft;
  onSaved: (id: string) => void;
};

/** Couldn't deliver, and Couldn't pick up: why, then one last look. */
export function ReasonForm({ customerName, reasons, initial, title, makeDraft, onSaved }: ReasonFormProps) {
  const [code, setCode] = useState<ReasonCode | null>(initial ?? null);
  const [extra, setExtra] = useState('');
  const [error, setError] = useState<string>();
  const [isChecking, setIsChecking] = useState(false);
  const reason = reasonText(reasons, code, extra);

  if (isChecking && reason.ok) {
    return (
      <ConfirmStep
        customerName={customerName}
        rows={[{ label: Strings.record.whatHappened, value: reason.value }]}
        title={title}
        draft={makeDraft(reason.value)}
        onSaved={onSaved}
        onChange={() => setIsChecking(false)}
      />
    );
  }

  const isOther = code === 'OTHER';
  return (
    <>
      <SectionCard title={Strings.record.whatHappened}>
        <ReasonPicker
          label={Strings.record.whatHappened}
          options={reasons}
          value={code}
          onChange={(next) => {
            setCode(next);
            setError(undefined);
          }}
        />
        {code === null ? (
          error ? <AppText color="danger" accessibilityLiveRegion="polite">{error}</AppText> : null
        ) : (
          <FormField
            label={isOther ? Strings.record.describe : Strings.record.more}
            optional={!isOther}
            value={extra}
            maxLength={EXTRA_MAX}
            error={error}
            onChangeText={(text) => {
              setExtra(text);
              setError(undefined);
            }}
          />
        )}
      </SectionCard>
      <PrimaryButton title={Strings.record.next} onPress={() => (reason.ok ? setIsChecking(true) : setError(reason.message))} />
    </>
  );
}
