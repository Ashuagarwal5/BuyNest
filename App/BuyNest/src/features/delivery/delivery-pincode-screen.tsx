import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { FormField } from '@/components/ui/form-field';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { Spacing } from '@/constants/theme';
import { useAddresses } from '@/features/addresses/addresses-context';
import { ServiceabilityNotice } from '@/features/checkout/components/serviceability-notice';
import { useDeliveryCheck } from '@/features/checkout/use-delivery-check';
import { deliveryPincode, isPincode } from '@/features/delivery/delivery-pincode';
import { useDeliveryPincode } from '@/features/delivery/delivery-pincode-context';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

/** Type a pincode to see whether DoorKart delivers there. Opened from "Deliver to" on Home. */
export function DeliveryPincodeScreen() {
  const router = useRouter();
  const { addresses } = useAddresses();
  const { typed, pincode, setTyped } = useDeliveryPincode();
  const [text, setText] = useState(pincode ?? '');
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const check = useDeliveryCheck(text, null);
  const savedPincode = deliveryPincode(null, addresses);

  const choose = (next: string | null) => {
    setTyped(next);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const submit = () => {
    setHasSubmitted(true);
    if (isPincode(text)) choose(text.trim());
  };

  return (
    <Screen edges={SCREEN_EDGES}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <AppText color="textSecondary">
          Enter your pincode to see if we deliver to you and what delivery costs.
        </AppText>
        <FormField
          autoFocus
          label="Pincode"
          value={text}
          onChangeText={(value) => setText(value.replace(/\D/g, ''))}
          onSubmitEditing={submit}
          error={hasSubmitted && !isPincode(text) ? 'Enter a 6-digit pincode' : undefined}
          placeholder="6 digits"
          keyboardType="number-pad"
          returnKeyType="done"
          autoComplete="postal-code"
          textContentType="postalCode"
          maxLength={6}
        />
        <ServiceabilityNotice check={check} chargeNote="the exact charge shows at checkout" />
        <PrimaryButton title="Use this pincode" onPress={submit} />
        {typed && savedPincode && savedPincode !== typed ? (
          <PrimaryButton
            title={`Use my saved address (${savedPincode})`}
            variant="secondary"
            onPress={() => choose(null)}
          />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
});
