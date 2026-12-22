import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import { type CheckoutDetails, type MapPin, pinPincodeMismatch } from '@/features/checkout/checkout-details';
import { useTheme } from '@/hooks/use-theme';

import { type GeocodedPlace, mergePinFields, type PinFields, suggestedFields } from '../pin-address';
import { MAP_PIN_SUPPORTED, MapPinPicker, MapPinPreview } from './map-pin-picker';

type MapPinFieldProps = {
  details: CheckoutDetails;
  /** The new pin (or null when removed), with address fields to fill in: only those the customer left empty. */
  onChange: (changes: Partial<CheckoutDetails>) => void;
};

/**
 * The optional map pin for an address: an invitation to pin it, then a small map of the pin with Change and Remove.
 * When the phone reads another pincode for the pin than the one typed, the customer is asked which is right; if they
 * keep both, the shop sees a warning.
 */
export function MapPinField({ details, onChange }: MapPinFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  // What the last pin filled in on this screen: those fields follow the pin when it moves.
  const [autoFilled, setAutoFilled] = useState<PinFields>({});
  if (!MAP_PIN_SUPPORTED) return null;

  const pin = details.pin;
  const mismatch = pinPincodeMismatch(details);

  const confirm = (next: MapPin, place: GeocodedPlace | null, landmark: string | null) => {
    setOpen(false);
    // A shop tapped on the map becomes the landmark ("Near The Pizzeria"), like the other fields the pin fills.
    const suggestion = { ...suggestedFields(place), ...(landmark ? { landmark } : {}) };
    const { changes, filled, conflicts } = mergePinFields(details, suggestion, autoFilled);
    onChange({ pin: next, ...changes });
    setAutoFilled(filled);
    if (Object.keys(conflicts).length === 0) return;
    // What the customer typed is theirs: replaced only if they say so.
    Alert.alert(
      'Use the address from the new pin?',
      `The pin is at ${next.label ?? 'a different place'}. Your typed address says something else.`,
      [
        { text: 'Keep my address', style: 'cancel' },
        {
          text: "Use the pin's address",
          onPress: () => {
            onChange(conflicts);
            setAutoFilled((current) => ({ ...current, ...conflicts }));
          },
        },
      ]
    );
  };

  return (
    <View style={styles.wrap}>
      {pin ? (
        <View style={[styles.pinned, { borderColor: theme.border, backgroundColor: theme.surface }]}>
          <MapPinPreview pin={pin} />
          <View style={styles.pinnedRow}>
            <Icon name="success" size={20} color="success" />
            <View style={styles.flex}>
              <AppText variant="captionStrong">Location pinned</AppText>
              <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                {pin.label ?? 'The delivery person can navigate straight to it.'}
              </AppText>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Change the map pin" hitSlop={10} onPress={() => setOpen(true)} style={styles.link}>
              <AppText variant="captionStrong" color="primary">Change</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove the map pin"
              hitSlop={10}
              onPress={() => {
                onChange({ pin: null });
                setAutoFilled({});
              }}
              style={styles.link}>
              <AppText variant="captionStrong" color="danger">Remove</AppText>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pin your location on the map. Helps us find your door. Optional."
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.invite,
            { borderColor: theme.primary, backgroundColor: theme.primarySoft, opacity: pressed ? 0.85 : 1 },
          ]}>
          <View style={[styles.inviteIcon, { backgroundColor: theme.surface }]}>
            <Icon name="map" size={22} color="primary" />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyStrong" color="primary">Pin your location on the map</AppText>
            <AppText variant="caption" color="textSecondary">Helps us find your door. Optional.</AppText>
          </View>
          <Icon name="chevron" size={20} color="primary" />
        </Pressable>
      )}
      {mismatch ? (
        <View style={[styles.warning, { borderColor: theme.danger, backgroundColor: theme.dangerSoft }]} accessibilityLiveRegion="polite">
          <Icon name="info" size={20} color="danger" />
          <View style={styles.flex}>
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
      {/* Mounted only while open, so the map (and the shop lookup) loads only when it is used. */}
      {open ? <MapPinPicker visible current={pin} onClose={() => setOpen(false)} onConfirm={confirm} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  flex: { flex: 1, gap: Spacing.half },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: Radius.medium,
    padding: Spacing.three,
    minHeight: 64,
  },
  inviteIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  pinned: { borderWidth: 1, borderRadius: Radius.medium, overflow: 'hidden' },
  pinnedRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.one },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
});
