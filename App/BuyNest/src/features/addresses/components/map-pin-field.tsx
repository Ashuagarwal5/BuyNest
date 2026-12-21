import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import { type CheckoutDetails, type MapPin, pinPincodeMismatch } from '@/features/checkout/checkout-details';
import { useTheme } from '@/hooks/use-theme';

import { fillEmptyFields, suggestedFields } from '../pin-address';
import { MAP_PIN_SUPPORTED, MapPinPicker } from './map-pin-picker';

type MapPinFieldProps = {
  details: CheckoutDetails;
  /** The new pin (or null when removed), with address fields to fill in: only those the customer left empty. */
  onChange: (changes: Partial<CheckoutDetails>) => void;
};

/**
 * The optional map pin for an address: add it, move it, or remove it. When the phone reads another pincode for the
 * pin than the one typed, the customer is asked which is right; if they keep both, the shop sees a warning.
 */
export function MapPinField({ details, onChange }: MapPinFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  if (!MAP_PIN_SUPPORTED) return null;

  const pin = details.pin;
  const mismatch = pinPincodeMismatch(details);

  const confirm = (next: MapPin, place: Parameters<typeof suggestedFields>[0]) => {
    setOpen(false);
    onChange({ pin: next, ...fillEmptyFields(details, suggestedFields(place)) });
  };

  return (
    <View style={styles.wrap}>
      {pin ? (
        <View style={[styles.box, { borderColor: theme.border, backgroundColor: theme.surface }]}>
          <Icon name="location" size={20} color="success" />
          <View style={styles.text}>
            <AppText variant="captionStrong">Map pin added</AppText>
            <AppText variant="caption" color="textSecondary">The delivery person can navigate straight to it.</AppText>
          </View>
        </View>
      ) : null}
      {mismatch ? (
        <View style={[styles.box, { borderColor: theme.danger, backgroundColor: theme.surface }]} accessibilityLiveRegion="polite">
          <Icon name="info" size={20} color="danger" />
          <View style={styles.text}>
            <AppText variant="captionStrong" color="danger">
              Your pin is in pincode {mismatch}, but you typed {details.pincode.trim()}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Use the pin&apos;s pincode, or move the pin. If both are right, leave it: the shop will check the address.
            </AppText>
            <PrimaryButton title={`Use ${mismatch}`} size="small" variant="secondary" onPress={() => onChange({ pincode: mismatch })} />
          </View>
        </View>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.flex}>
          <PrimaryButton
            title={pin ? 'Move the pin' : 'Add a map pin (optional)'}
            size="small"
            variant="secondary"
            accessibilityLabel={pin ? 'Move the map pin' : 'Add a map pin to show your exact door. Optional.'}
            onPress={() => setOpen(true)}
          />
        </View>
        {pin ? (
          <View style={styles.flex}>
            <PrimaryButton title="Remove pin" size="small" variant="secondary" onPress={() => onChange({ pin: null })} />
          </View>
        ) : null}
      </View>
      {/* Mounted only while open, so the map (and the shop lookup) loads only when it is used. */}
      {open ? <MapPinPicker visible current={pin} onClose={() => setOpen(false)} onConfirm={confirm} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
  text: { flex: 1, gap: Spacing.one },
});
