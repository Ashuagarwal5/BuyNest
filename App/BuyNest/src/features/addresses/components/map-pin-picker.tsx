import * as Location from 'expo-location';
import { useRef, useState } from 'react';
import { Alert, Modal, StyleSheet, View } from 'react-native';
import MapView, { type Region } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Spacing } from '@/constants/theme';
import { type MapPin, roundCoordinate } from '@/features/checkout/checkout-details';
import { useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { fetchShopInfo } from '@/services/api/catalog-api';

import { type GeocodedPlace, geocodedPincode } from '../pin-address';

/** The map pin works in the app on phones; the web build has no map. */
export const MAP_PIN_SUPPORTED = true;

/** Street level, for a pin the customer already placed or their own location. */
const CLOSE = { latitudeDelta: 0.004, longitudeDelta: 0.004 };
/** A few streets around the shop. */
const NEAR_SHOP = { latitudeDelta: 0.03, longitudeDelta: 0.03 };
/** All of India, when the shop location is not set yet. */
const INDIA: Region = { latitude: 22.5, longitude: 79, latitudeDelta: 20, longitudeDelta: 20 };

export type MapPinPickerProps = {
  visible: boolean;
  /** The pin placed earlier, to start from. */
  current: MapPin | null;
  onClose: () => void;
  /** The pin, and what the phone could tell about the spot (null when it could not look it up). */
  onConfirm: (pin: MapPin, place: GeocodedPlace | null) => void;
};

/**
 * A full-screen map with a pin fixed in its middle: the customer moves the map until the pin is on their door, or
 * jumps to where their phone is. Location permission is asked only when they tap "Use my location"; without it they
 * can still move the map by hand. Everything works without a pin too: it is optional.
 */
export function MapPinPicker({ visible, current, onClose, onConfirm }: MapPinPickerProps) {
  const theme = useTheme();
  const mapRef = useRef<MapView>(null);
  const shop = useApiData('shop-info', (signal) => fetchShopInfo(signal));
  const shopLocation = shop.status === 'success' ? shop.data.location : null;
  const start: Region = current
    ? { latitude: current.latitude, longitude: current.longitude, ...CLOSE }
    : shopLocation
      ? { ...shopLocation, ...NEAR_SHOP }
      : INDIA;
  const [center, setCenter] = useState<Region | null>(null);
  const [locating, setLocating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Wait for the shop location before drawing the map, so it opens in the right place (not for long: errors go on).
  const ready = current !== null || shop.status !== 'loading';

  const useMyLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Location is off for DoorKart', 'You can still move the map by hand to put the pin on your door.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const region = { latitude: position.coords.latitude, longitude: position.coords.longitude, ...CLOSE };
      mapRef.current?.animateToRegion(region, 400);
      setCenter(region);
    } catch {
      Alert.alert('Could not find your location', 'Check that location is on, or move the map by hand.');
    } finally {
      setLocating(false);
    }
  };

  const confirm = async () => {
    if (confirming) return;
    const spot = center ?? start;
    // An all-India view is not a pin on anyone's door.
    if (spot.latitudeDelta > 1) {
      Alert.alert('Zoom in to your door', 'Move and zoom the map until the pin is on your house or building.');
      return;
    }
    setConfirming(true);
    const latitude = roundCoordinate(spot.latitude);
    const longitude = roundCoordinate(spot.longitude);
    let place: GeocodedPlace | null = null;
    try {
      // The phone's own lookup: it can fail offline, and then the customer just types the address.
      place = (await Location.reverseGeocodeAsync({ latitude, longitude }))[0] ?? null;
    } catch {
      place = null;
    }
    setConfirming(false);
    onConfirm({ latitude, longitude, pincode: geocodedPincode(place) }, place);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.flex, { backgroundColor: theme.background }]}>
        {ready ? (
          <MapView
            ref={mapRef}
            style={StyleSheet.absoluteFill}
            initialRegion={start}
            onRegionChangeComplete={setCenter}
            showsUserLocation
            showsMyLocationButton={false}
            toolbarEnabled={false}
            accessibilityLabel="Map. Move it until the pin in the middle is on your door."
          />
        ) : null}
        {/* The pin stays in the middle; its point marks the spot. */}
        <View pointerEvents="none" style={styles.pinLayer}>
          <View style={styles.pinLift}>
            <Icon name="location" size={44} color="primary" />
          </View>
        </View>

        <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
          <View style={[styles.hint, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <AppText variant="captionStrong">Move the map until the pin is on your door</AppText>
            <AppText variant="caption" color="textSecondary">The delivery person uses it to find you. It is optional.</AppText>
          </View>
        </SafeAreaView>

        <SafeAreaView edges={['bottom']} style={[styles.bottom, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <PrimaryButton title="Use my location" variant="secondary" loading={locating} onPress={useMyLocation} />
          <PrimaryButton title="Confirm this spot" loading={confirming} disabled={!ready} onPress={confirm} />
          <PrimaryButton title="Cancel" variant="secondary" size="small" onPress={onClose} />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pinLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  // Lifts the icon so its tip, not its middle, sits on the map's centre.
  pinLift: { marginBottom: 44 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, padding: Spacing.three },
  hint: { borderWidth: 1, borderRadius: Radius.medium, padding: Spacing.three, gap: Spacing.half },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: Spacing.three,
    gap: Spacing.two,
    borderTopWidth: 1,
    borderTopLeftRadius: Radius.large,
    borderTopRightRadius: Radius.large,
  },
});
