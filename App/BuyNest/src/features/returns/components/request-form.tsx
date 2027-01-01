import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { PrimaryButton } from '@/components/ui/primary-button';
import { QuantitySelector } from '@/components/ui/quantity-selector';
import { SectionCard } from '@/components/ui/section-card';
import { TextLink } from '@/components/ui/text-link';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { DETAILS_MAX } from '@/features/returns/return-request-model';
import { useTheme } from '@/hooks/use-theme';

/** The parts the return request and the replacement request have in common. */

type RequestFormProps = {
  children: ReactNode;
  submitTitle: string;
  request: { busy: boolean; uncertain: boolean; error: string; change: () => void };
  onSubmit: () => void;
};

/** The scrolling form with its error and its button. */
export function RequestForm({ children, submitTitle, request, onSubmit }: RequestFormProps) {
  const { busy, uncertain, error, change } = request;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={requestStyles.content}>
        {children}
        {error ? (
          <AppText color="danger" accessibilityLiveRegion="polite">
            {error}
          </AppText>
        ) : null}
        <PrimaryButton title={uncertain ? 'Try again' : submitTitle} loading={busy} onPress={onSubmit} />
        {uncertain && !busy ? <TextLink title="Change the request" onPress={change} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type ItemRowProps = { name: string; note: string; available: number; quantity: number; disabled: boolean; onChange: (delta: number) => void };

/** One line of the order, with how many units to choose when any can be. */
export function ItemRow({ name, note, available, quantity, disabled, onChange }: ItemRowProps) {
  return (
    <View style={styles.item}>
      <View style={styles.flex}>
        <AppText variant="bodyStrong" color={available > 0 ? 'text' : 'textSecondary'}>
          {name}
        </AppText>
        <AppText variant="caption" color="textSecondary">
          {note}
        </AppText>
      </View>
      {available > 0 ? (
        <QuantitySelector
          size="small"
          quantity={quantity}
          canDecrement={!disabled && quantity > 0}
          canIncrement={!disabled && quantity < available}
          onDecrement={() => onChange(-1)}
          onIncrement={() => onChange(1)}
        />
      ) : null}
    </View>
  );
}

type ReasonFieldsProps<Reason extends string> = {
  title: string;
  options: readonly { value: Reason; label: string }[];
  reason: Reason | null;
  onReason: (reason: Reason) => void;
  details: string;
  onDetails: (details: string) => void;
  disabled: boolean;
};

/** Why, and anything else the shop should know. "Other" reasons need the details. */
export function ReasonFields<Reason extends string>({ title, options, reason, onReason, details, onDetails, disabled }: ReasonFieldsProps<Reason>) {
  const theme = useTheme();
  return (
    <SectionCard title={title}>
      <View accessibilityRole="radiogroup" style={requestStyles.block}>
        {options.map((option) => {
          const checked = reason === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => onReason(option.value)}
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
        onChangeText={onDetails}
        editable={!disabled}
        multiline
        maxLength={DETAILS_MAX}
        textAlignVertical="top"
        style={styles.details}
        placeholder={reason === 'OTHER' ? 'Tell the shop what is wrong' : 'Anything the shop should know'}
        hint={`${details.length} / ${DETAILS_MAX} characters. Plain text, no links.`}
      />
    </SectionCard>
  );
}

/** What happens after the request, in numbered steps, and until when it can be taken back. */
export function NextSteps({ steps }: { steps: readonly string[] }) {
  const theme = useTheme();
  return (
    <SectionCard title="What happens next">
      {steps.map((text, index) => (
        <View key={text} style={styles.step}>
          <View style={[styles.stepNumber, { backgroundColor: theme.primarySoft }]}>
            <AppText variant="captionStrong" color="primary">
              {index + 1}
            </AppText>
          </View>
          <AppText style={styles.flex}>{text}</AppText>
        </View>
      ))}
      <AppText variant="caption" color="textSecondary">
        You can withdraw the request until the shop decides.
      </AppText>
    </SectionCard>
  );
}

export const requestStyles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  block: {
    gap: Spacing.two,
  },
});

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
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
