import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { ValueRow } from '@/components/ui/value-row';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import type { Draft } from '@/features/record/record-model';
import { SubmitButton } from '@/features/record/submit-button';

type ConfirmStepProps = {
  customerName: string;
  /** Cash that changes hands, the largest thing on the screen. */
  amount?: { label: string; value: string };
  rows?: { label: string; value: string }[];
  note?: string;
  title: string;
  draft: Draft;
  onSaved: (id: string) => void;
  /** Back to the earlier step; absent when there was none. */
  onChange?: () => void;
};

/** The last look before something is recorded: for whom, what, and how much cash. */
export function ConfirmStep({ customerName, amount, rows = [], note, title, draft, onSaved, onChange }: ConfirmStepProps) {
  return (
    <>
      <SectionCard title={Strings.record.checkTitle}>
        <View>
          <AppText variant="heading">{customerName}</AppText>
          <AppText color="textSecondary">{draft.reference}</AppText>
        </View>
        {amount ? (
          <View accessible>
            <AppText color="textSecondary">{amount.label}</AppText>
            <AppText variant="display" color="primary">{amount.value}</AppText>
          </View>
        ) : null}
        {rows.length > 0 ? <View style={styles.rows}>{rows.map((row) => <ValueRow key={row.label} label={row.label} value={row.value} />)}</View> : null}
        {note ? <AppText variant="bodyStrong" color="accentStrong">{note}</AppText> : null}
      </SectionCard>
      <SubmitButton title={title} draft={draft} onSaved={onSaved} />
      {onChange ? <PrimaryButton title={Strings.record.change} variant="secondary" onPress={onChange} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  rows: { gap: Spacing.one },
});
