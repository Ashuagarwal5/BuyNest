import { useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';

import { FormField } from '@/components/ui/form-field';
import { PrimaryButton } from '@/components/ui/primary-button';
import { SectionCard } from '@/components/ui/section-card';
import { MapPinField } from '@/features/addresses/components/map-pin-field';
import type { CheckoutDetails, CheckoutErrors } from '@/features/checkout/checkout-details';

type TextField = Exclude<keyof CheckoutDetails, 'deliveryAreaId' | 'pin'>;

type AddressFormProps = {
  details: CheckoutDetails;
  /** Only the errors that should currently be visible. */
  errors: CheckoutErrors;
  onChange: (field: TextField, value: string) => void;
  onBlur: (field: TextField) => void;
  /** The map pin was added, moved or removed (with any empty fields the phone could fill in). */
  onPinChange: (changes: Partial<CheckoutDetails>) => void;
  compact?: boolean;
};

export function AddressForm({ details, errors, onChange, onBlur, onPinChange, compact = false }: AddressFormProps) {
  const [showOptional, setShowOptional] = useState(false);
  const optionalVisible = !compact || showOptional || Boolean(details.addressLine2 || details.landmark || errors.addressLine2 || errors.landmark);
  const phoneRef = useRef<TextInputInstance>(null);
  const line1Ref = useRef<TextInputInstance>(null);
  const line2Ref = useRef<TextInputInstance>(null);
  const landmarkRef = useRef<TextInputInstance>(null);
  const cityRef = useRef<TextInputInstance>(null);
  const pincodeRef = useRef<TextInputInstance>(null);
  const stateRef = useRef<TextInputInstance>(null);
  const instructionsRef = useRef<TextInputInstance>(null);

  const bind = (field: TextField) => ({
    value: details[field],
    error: errors[field],
    onChangeText: (value: string) => onChange(field, value),
    onBlur: () => onBlur(field),
  });

  return (
    <>
      <SectionCard title="Contact details">
        <FormField
          label="Full Name"
          placeholder="Name of the person receiving the order"
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => phoneRef.current?.focus()}
          {...bind('fullName')}
        />
        <FormField
          ref={phoneRef}
          label="Mobile Number"
          placeholder="10-digit mobile number"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={14}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => line1Ref.current?.focus()}
          {...bind('phone')}
        />
      </SectionCard>

      <SectionCard title="Delivery address">
        <MapPinField details={details} onChange={onPinChange} />
        <FormField
          ref={line1Ref}
          label="Address Line 1"
          placeholder="House / flat number, street"
          autoCapitalize="words"
          autoComplete="address-line1"
          textContentType="streetAddressLine1"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => optionalVisible ? line2Ref.current?.focus() : cityRef.current?.focus()}
          {...bind('addressLine1')}
        />
        {compact && !optionalVisible ? <PrimaryButton title="Add landmark or address details (optional)" size="small" variant="secondary" onPress={() => setShowOptional(true)} /> : null}
        {optionalVisible ? <>
        <FormField
          ref={line2Ref}
          label="Address Line 2"
          optional
          placeholder="Colony, building, floor"
          autoCapitalize="words"
          autoComplete="address-line2"
          textContentType="streetAddressLine2"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => landmarkRef.current?.focus()}
          {...bind('addressLine2')}
        />
        <FormField
          ref={landmarkRef}
          label="Landmark"
          optional
          placeholder="Nearby shop, temple, school"
          autoCapitalize="words"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => cityRef.current?.focus()}
          {...bind('landmark')}
        />
        </> : null}
        <FormField
          ref={cityRef}
          label="City"
          placeholder="City or town"
          autoCapitalize="words"
          textContentType="addressCity"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => pincodeRef.current?.focus()}
          {...bind('city')}
        />
        <FormField
          ref={pincodeRef}
          label="Pincode"
          placeholder="6-digit pincode"
          keyboardType="number-pad"
          autoComplete="postal-code"
          textContentType="postalCode"
          maxLength={6}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => stateRef.current?.focus()}
          {...bind('pincode')}
        />
        <FormField
          ref={stateRef}
          label="State"
          optional
          placeholder="For example Rajasthan"
          autoCapitalize="words"
          textContentType="addressState"
          maxLength={100}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => instructionsRef.current?.focus()}
          {...bind('state')}
        />
        <FormField
          ref={instructionsRef}
          label="Delivery instructions"
          optional
          placeholder="Gate, floor, when to call (seen by the delivery person)"
          maxLength={200}
          returnKeyType="done"
          {...bind('deliveryInstructions')}
        />
      </SectionCard>
    </>
  );
}
