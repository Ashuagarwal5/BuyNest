import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  View,
} from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import {
  ADDRESS_LABELS,
  type AddressDraft,
  type AddressLabel,
} from '@/features/addresses/address-types';
import { useAddresses } from '@/features/addresses/addresses-context';
import { useAuth } from '@/features/auth/auth-context';
import { isCheckoutNext } from '@/features/auth/registration-form';
import {
  type CheckoutErrors,
  type CheckoutField,
  emptyCheckoutDetails,
  hasErrors,
  normalizeMobileNumber,
  validateCheckoutDetails,
} from '@/features/checkout/checkout-details';
import { AddressForm } from '@/features/checkout/components/address-form';
import { ServiceabilityNotice } from '@/features/checkout/components/serviceability-notice';
import { useDeliveryCheck } from '@/features/checkout/use-delivery-check';
import { useDeliveryPincode } from '@/features/delivery/delivery-pincode-context';
import { useTheme } from '@/hooks/use-theme';
import { toApiError } from '@/services/api/api-error';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

/** Add a new address, or change a saved one. The route's `id` is "new" or a saved address's id. */
export function AddressEditorScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { addresses, isHydrated, error: addressError, reload } = useAddresses();
  const { state: auth, continueAsGuest, retrySession } = useAuth();
  const { typed: typedPincode } = useDeliveryPincode();

  const isNew = id === 'new';
  const existing = addresses.find((address) => address.id === id);
  const title = isNew ? 'New address' : 'Edit address';

  if (auth.status === 'error') return <Screen edges={SCREEN_EDGES}><ErrorState error={auth.error} onRetry={retrySession} /></Screen>;

  if (auth.status === 'signedOut' && auth.reason === 'expired') {
    return (
      <Screen edges={SCREEN_EDGES}>
        <Stack.Screen options={{ title }} />
        <EmptyState icon="location" title="Sign in again" message="Your session ended. Sign in before changing your account addresses."
          actionLabel="Sign in" onAction={() => router.push('/sign-in')} />
        <View style={styles.footer}><PrimaryButton title="Continue as guest" onPress={continueAsGuest} /></View>
      </Screen>
    );
  }

  if (!isHydrated) {
    return (
      <Screen edges={SCREEN_EDGES}>
        <Stack.Screen options={{ title }} />
        <LoadingState />
      </Screen>
    );
  }
  if (!isNew && !existing) {
    return (
      <Screen edges={SCREEN_EDGES}>
        <Stack.Screen options={{ title }} />
        {addressError ? (
          <ErrorState error={addressError} onRetry={() => void reload()} />
        ) : (
          <EmptyState icon="location" title="Address not found" message="It may have been deleted." />
        )}
      </Screen>
    );
  }

  // Mounted only now, so the form always starts from the loaded address.
  return (
    <EditorForm
      key={`${auth.status === 'signedIn' ? auth.token : auth.status}:${existing?.id ?? 'new'}`}
      title={title}
      initial={
        existing
          ? { ...existing }
          : {
              ...emptyCheckoutDetails,
              pincode: typedPincode ?? '',
              fullName: auth.status === 'signedIn' ? auth.account.fullName ?? '' : '',
              phone: auth.status === 'signedIn' ? auth.account.mobile ?? '' : '',
              label: addresses.length === 0 ? 'Home' : 'Other',
              isDefault: addresses.length === 0,
            }
      }
      editingId={existing?.id ?? null}
    />
  );
}

function EditorForm({
  title,
  initial,
  editingId,
}: {
  title: string;
  initial: AddressDraft;
  editingId: string | null;
}) {
  const theme = useTheme();
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const { next } = useLocalSearchParams<{ next?: string | string[] }>();
  const { add, update } = useAddresses();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [draft, setDraft] = useState<AddressDraft>(initial);
  const [touched, setTouched] = useState<Partial<Record<CheckoutField, boolean>>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Whether DoorKart delivers to this pincode. An address it does not serve can still be saved; orders check again.
  const deliveryCheck = useDeliveryCheck(draft.pincode, draft.pin);
  const errors = validateCheckoutDetails(draft);
  const visibleErrors: CheckoutErrors = {};
  for (const field of Object.keys(errors) as CheckoutField[]) {
    if (hasSubmitted || touched[field]) {
      visibleErrors[field] = errors[field];
    }
  }

  const change = (changes: Partial<AddressDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));

  const save = async () => {
    if (isSaving) return;
    setHasSubmitted(true);
    const mobile = normalizeMobileNumber(draft.phone);
    if (hasErrors(errors) || mobile === null) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    const clean: AddressDraft = {
      label: draft.label,
      isDefault: draft.isDefault,
      fullName: draft.fullName.trim(),
      phone: mobile,
      addressLine1: draft.addressLine1.trim(),
      addressLine2: draft.addressLine2.trim(),
      landmark: draft.landmark.trim(),
      city: draft.city.trim(),
      pincode: draft.pincode.trim(),
      state: draft.state.trim(),
      deliveryInstructions: draft.deliveryInstructions.trim(),
      // The server finds the area from the address.
      deliveryAreaId: null,
      pin: draft.pin,
    };

    setIsSaving(true);
    setSaveError(null);
    try {
      if (editingId) {
        await update(editingId, clean);
      } else if (await add(clean) === 'full') {
        Alert.alert('Address book is full', 'Delete a saved address to add another.');
        return;
      }
      if (isCheckoutNext(next)) router.replace('/checkout');
      else router.back();
    } catch (error) {
      setSaveError(toApiError(error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title }} />
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
        style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          <SectionCard title="Save as">
            <View style={styles.chips}>
              {ADDRESS_LABELS.map((label: AddressLabel) => {
                const isSelected = draft.label === label;
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => change({ label })}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected ? theme.primary : theme.background,
                        borderColor: isSelected ? theme.primary : theme.border,
                      },
                    ]}>
                    <AppText variant="captionStrong" color={isSelected ? 'textOnPrimary' : 'text'}>
                      {label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </SectionCard>

          <AddressForm
            details={draft}
            errors={visibleErrors}
            onChange={(field, value) => change({ [field]: value })}
            onBlur={(field) => setTouched((current) => ({ ...current, [field]: true }))}
            onPinChange={change}
          />

          <ServiceabilityNotice check={deliveryCheck} />

          <View style={styles.defaultRow}>
            <View style={styles.flex}>
              <AppText variant="bodyStrong">Make this my default address</AppText>
              <AppText variant="caption" color="textSecondary">
                Checkout starts with it.
              </AppText>
            </View>
            <Switch
              accessibilityLabel="Make this my default address"
              value={draft.isDefault}
              onValueChange={(isDefault) => change({ isDefault })}
              trackColor={{ true: theme.primary, false: theme.border }}
            />
          </View>
        </ScrollView>

        <View
          style={[styles.footer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {saveError ? <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">{saveError}</AppText> : null}
          <PrimaryButton title={editingId ? 'Save changes' : 'Save address'} onPress={() => void save()} loading={isSaving} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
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
  chips: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  chip: {
    minHeight: MinTouchTarget - 8,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  defaultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.one,
    minHeight: MinTouchTarget,
  },
  footer: {
    padding: Spacing.three,
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
