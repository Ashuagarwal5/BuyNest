import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import MapView, { type LatLng, type PoiClickEvent, type Region } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { type MapPin, roundCoordinate } from '@/features/checkout/checkout-details';
import { useApiData } from '@/hooks/use-api-data';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { fetchShopInfo } from '@/services/api/catalog-api';

import { describePlace, type GeocodedPlace, geocodedPincode, landmarkFor, metresBetween, shopName } from '../pin-address';

/** The map pin works in the app on phones; the web build has no map. */
export const MAP_PIN_SUPPORTED = true;

/** Street level, for a pin the customer already placed or their own location. */
const CLOSE = { latitudeDelta: 0.004, longitudeDelta: 0.004 };
/** A few streets around the shop. */
const NEAR_SHOP = { latitudeDelta: 0.01, longitudeDelta: 0.01 };
/** All of India, when the shop location is not set yet. */
const INDIA: Region = { latitude: 22.5, longitude: 79, latitudeDelta: 20, longitudeDelta: 20 };
/** Wider than this is not a pin on anyone's door. */
const MAX_PIN_DELTA = 0.05;
/** How long the map must stay still before the phone is asked what is there. */
const LOOKUP_DELAY_MS = 450;
/** A tapped shop stays the landmark while the pin is within this many metres of it. */
const NEAR_SHOP_METRES = 150;
/** Tapping shops on the map needs Google Maps: Android. Apple Maps (iPhone) does not report the taps. */
const CAN_TAP_SHOPS = Platform.OS === 'android';

export type MapPinPickerProps = {
  visible: boolean;
  /** The pin placed earlier, to start from. */
  current: MapPin | null;
  onClose: () => void;
  /**
   * The pin, what the phone could tell about the spot (null when it could not look it up), and the landmark from a
   * shop the customer tapped on the map ("Near The Pizzeria"), when the pin is still at it.
   */
  onConfirm: (pin: MapPin, place: GeocodedPlace | null, landmark: string | null) => void;
};

type Lookup =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; key: string; place: GeocodedPlace | null }
  | { status: 'zoomed-out' };

const keyOf = (region: Region) => `${roundCoordinate(region.latitude)},${roundCoordinate(region.longitude)}`;

/** The phone's own lookup of a spot (free, no key): null when it fails, for example offline. */
async function lookUp(region: Region): Promise<GeocodedPlace | null> {
  try {
    return (await Location.reverseGeocodeAsync({ latitude: region.latitude, longitude: region.longitude }))[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * A full-screen map with a pin fixed in its middle: the customer moves the map until the pin is on their door, or
 * jumps to where their phone is. The card at the bottom says, a moment after the map stops, what the phone knows about
 * the spot. Location permission is asked only when they tap the my-location button; without it they can still move
 * the map by hand. The pin is optional throughout.
 */
export function MapPinPicker({ visible, current, onClose, onConfirm }: MapPinPickerProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const mapRef = useRef<MapView>(null);
  const shop = useApiData('shop-info', (signal) => fetchShopInfo(signal));
  const shopLocation = shop.status === 'success' ? shop.data.location : null;
  const start: Region = current
    ? { latitude: current.latitude, longitude: current.longitude, ...CLOSE }
    : shopLocation
      ? { ...shopLocation, ...NEAR_SHOP }
      : INDIA;
  const [center, setCenter] = useState<Region | null>(null);
  const [moving, setMoving] = useState(false);
  const [lookup, setLookup] = useState<Lookup>({ status: 'idle' });
  const [locating, setLocating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // A shop or place the customer tapped on the map: the pin jumps to it and it becomes the landmark.
  const [tappedShop, setTappedShop] = useState<{ name: string; coordinate: LatLng } | null>(null);
  // Created once; the animation moves it without re-rendering.
  const [lift] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestKey = useRef<string | null>(null);
  // Wait for the shop location before drawing the map, so it opens in the right place (errors go on to India).
  const ready = current !== null || shop.status !== 'loading';

  // Nothing may run after the picker closes.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const raisePin = (up: boolean) => {
    Animated.spring(lift, { toValue: up ? -12 : 0, useNativeDriver: true, speed: 24, bounciness: up ? 0 : 8 }).start();
  };

  const onMoveStart = () => {
    if (timer.current) clearTimeout(timer.current);
    latestKey.current = null;
    if (!moving) {
      setMoving(true);
      raisePin(true);
    }
  };

  const onMoveEnd = (region: Region) => {
    setCenter(region);
    // Moved away from the tapped shop: it is no longer the landmark.
    if (tappedShop && metresBetween(region, tappedShop.coordinate) > NEAR_SHOP_METRES) setTappedShop(null);
    setMoving(false);
    raisePin(false);
    if (timer.current) clearTimeout(timer.current);
    if (region.latitudeDelta > MAX_PIN_DELTA) {
      setLookup({ status: 'zoomed-out' });
      return;
    }
    const key = keyOf(region);
    latestKey.current = key;
    setLookup({ status: 'loading' });
    timer.current = setTimeout(async () => {
      const place = await lookUp(region);
      // Only the answer for where the map is now.
      if (latestKey.current === key) setLookup({ status: 'done', key, place });
    }, LOOKUP_DELAY_MS);
  };

  const goToMyLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Location is off for DoorKart', 'You can still move the map by hand to put the pin on your door.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      mapRef.current?.animateToRegion({ latitude: position.coords.latitude, longitude: position.coords.longitude, ...CLOSE }, 500);
    } catch {
      Alert.alert('Could not find your location', 'Check that location is on, or move the map by hand.');
    } finally {
      setLocating(false);
    }
  };

  const onShopTap = (event: PoiClickEvent) => {
    const { name, coordinate } = event.nativeEvent;
    if (!shopName(name)) return;
    setTappedShop({ name, coordinate });
    const zoom = center && center.latitudeDelta < CLOSE.latitudeDelta ? center : CLOSE;
    mapRef.current?.animateToRegion({ ...coordinate, latitudeDelta: zoom.latitudeDelta, longitudeDelta: zoom.longitudeDelta }, 400);
  };

  const confirm = async () => {
    if (confirming) return;
    const spot = center ?? start;
    if (spot.latitudeDelta > MAX_PIN_DELTA) {
      Alert.alert('Zoom in to your door', 'Move and zoom the map until the pin is on your house or building.');
      return;
    }
    setConfirming(true);
    const key = keyOf(spot);
    // Reuse the answer already shown for this spot; ask again only if it is not in yet.
    const place = lookup.status === 'done' && lookup.key === key ? lookup.place : await lookUp(spot);
    setConfirming(false);
    const words = describePlace(place);
    const landmark = tappedShop && metresBetween(spot, tappedShop.coordinate) <= NEAR_SHOP_METRES ? landmarkFor(tappedShop.name) : '';
    const label = [landmark, words?.title, words?.detail].filter(Boolean).join(', ');
    onConfirm(
      {
        latitude: roundCoordinate(spot.latitude),
        longitude: roundCoordinate(spot.longitude),
        pincode: geocodedPincode(place),
        label: label || null,
      },
      place,
      landmark || null
    );
  };

  const words = lookup.status === 'done' ? describePlace(lookup.place) : null;
  const landmark = tappedShop ? landmarkFor(tappedShop.name) : '';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.flex, { backgroundColor: theme.background }]}>
        {ready ? (
          <MapView
            ref={mapRef}
            style={StyleSheet.absoluteFill}
            initialRegion={start}
            // The app's own light or dark look, not the phone's.
            userInterfaceStyle={scheme}
            onRegionChange={onMoveStart}
            onRegionChangeComplete={onMoveEnd}
            onPoiClick={onShopTap}
            showsUserLocation
            showsMyLocationButton={false}
            showsCompass={false}
            toolbarEnabled={false}
            accessibilityLabel="Map. Move it until the pin in the middle is on your door, or tap a nearby shop to use it as your landmark."
          />
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color={theme.primary} />
          </View>
        )}

        {/* The pin stays in the middle, its tip on the map's centre; it lifts while the map moves. */}
        <View pointerEvents="none" style={styles.pinLayer}>
          <Animated.View style={[styles.pinColumn, { transform: [{ translateY: lift }] }]}>
            {!moving ? (
              <View style={[styles.bubble, { backgroundColor: theme.text }]}>
                <AppText variant="captionStrong" color="background">
                  Your order will be delivered here
                </AppText>
              </View>
            ) : null}
            <View style={[styles.pinHead, { backgroundColor: theme.primary, borderColor: theme.surface }]}>
              <View style={[styles.pinDot, { backgroundColor: theme.surface }]} />
            </View>
            <View style={[styles.pinTail, { backgroundColor: theme.primary }]} />
          </Animated.View>
          <View style={styles.pinShadow} />
        </View>

        <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
          <View style={styles.topRow} pointerEvents="box-none">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close the map"
              onPress={onClose}
              hitSlop={8}
              style={[styles.round, { backgroundColor: theme.surface, borderColor: theme.border }, Shadows.card]}>
              <Icon name="back" size={22} />
            </Pressable>
            <View style={[styles.hint, { backgroundColor: theme.surface, borderColor: theme.border }, Shadows.card]}>
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {CAN_TAP_SHOPS ? 'Move the map to your door, or tap a nearby shop' : 'Move the map to put the pin on your door'}
              </AppText>
            </View>
          </View>
        </SafeAreaView>

        <View style={styles.bottomStack} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to my location"
            onPress={goToMyLocation}
            style={[styles.round, styles.myLocation, { backgroundColor: theme.surface, borderColor: theme.border }, Shadows.card]}>
            {locating ? <ActivityIndicator color={theme.primary} /> : <Icon name="myLocation" size={22} color="primary" />}
          </Pressable>

          <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }, Shadows.floating]}>
            <AppText variant="overline" color="textSecondary">
              Delivering to
            </AppText>
            <View style={styles.placeRow} accessibilityLiveRegion="polite">
              <Icon name="location" size={22} color="primary" />
              <View style={styles.flex}>
                {moving || lookup.status === 'loading' || lookup.status === 'idle' ? (
                  <AppText variant="bodyStrong" color="textSecondary">
                    Finding the address…
                  </AppText>
                ) : lookup.status === 'zoomed-out' ? (
                  <>
                    <AppText variant="bodyStrong">Zoom in to your door</AppText>
                    <AppText variant="caption" color="textSecondary">
                      Pinch the map open until you can see your street.
                    </AppText>
                  </>
                ) : landmark ? (
                  <>
                    <AppText variant="bodyStrong" numberOfLines={1}>
                      {landmark}
                    </AppText>
                    {words ? (
                      <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                        {[words.title, words.detail].filter(Boolean).join(', ')}
                      </AppText>
                    ) : null}
                    <AppText variant="caption" color="textSecondary">
                      Saved as your landmark. You will add your house number next.
                    </AppText>
                  </>
                ) : words ? (
                  <>
                    <AppText variant="bodyStrong" numberOfLines={1}>
                      {words.title}
                    </AppText>
                    {words.detail ? (
                      <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                        {words.detail}
                      </AppText>
                    ) : null}
                    {words.approximate ? (
                      <AppText variant="caption" color="textSecondary">
                        {CAN_TAP_SHOPS
                          ? 'Exact street not found here. Tap a nearby shop on the map to use it as your landmark, or add your house and street next.'
                          : 'Exact street not found here. You will add your house and street next; the pin shows the way.'}
                      </AppText>
                    ) : null}
                  </>
                ) : (
                  <>
                    <AppText variant="bodyStrong">Pinned spot</AppText>
                    <AppText variant="caption" color="textSecondary">
                      We could not read the street here. You can type the address after confirming.
                    </AppText>
                  </>
                )}
              </View>
            </View>
            <PrimaryButton title="Confirm location" loading={confirming} disabled={!ready || moving} onPress={confirm} />
          </SafeAreaView>
        </View>
      </View>
    </Modal>
  );
}

/** A small still map of a placed pin, for the address form. Not interactive: "Change" opens the picker. */
export function MapPinPreview({ pin }: { pin: Pick<MapPin, 'latitude' | 'longitude'> }) {
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <View style={styles.preview} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
      <MapView
        style={StyleSheet.absoluteFill}
        region={{ latitude: pin.latitude, longitude: pin.longitude, latitudeDelta: 0.003, longitudeDelta: 0.003 }}
        // A picture of the map on Android: cheap inside a scrolling form.
        liteMode={Platform.OS === 'android'}
        userInterfaceStyle={scheme}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
      />
      <View style={styles.pinLayer}>
        <View style={styles.pinColumnSmall}>
          <View style={[styles.pinHeadSmall, { backgroundColor: theme.primary, borderColor: theme.surface }]}>
            <View style={[styles.pinDotSmall, { backgroundColor: theme.surface }]} />
          </View>
          <View style={[styles.pinTailSmall, { backgroundColor: theme.primary }]} />
        </View>
      </View>
    </View>
  );
}

const PIN = 40;
const SMALL_PIN = 26;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pinLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  // Its bottom edge (the tail's tip) on the centre, whatever shows above it.
  pinColumn: { position: 'absolute', bottom: '50%', alignItems: 'center' },
  bubble: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: Radius.small, marginBottom: Spacing.two },
  pinHead: { width: PIN, height: PIN, borderRadius: PIN / 2, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  pinDot: { width: 12, height: 12, borderRadius: 6 },
  pinTail: { width: 4, height: 14, borderRadius: 2, marginTop: -2 },
  pinShadow: { position: 'absolute', width: 14, height: 5, borderRadius: 7, backgroundColor: 'rgba(0, 0, 0, 0.28)' },
  pinColumnSmall: { position: 'absolute', bottom: '50%', alignItems: 'center' },
  pinHeadSmall: { width: SMALL_PIN, height: SMALL_PIN, borderRadius: SMALL_PIN / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  pinDotSmall: { width: 8, height: 8, borderRadius: 4 },
  pinTailSmall: { width: 3, height: 10, borderRadius: 2, marginTop: -2 },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { flexShrink: 1, borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  bottomStack: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  myLocation: { alignSelf: 'flex-end', marginRight: Spacing.three, marginBottom: Spacing.three },
  sheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: Radius.xlarge,
    borderTopRightRadius: Radius.xlarge,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    gap: Spacing.three,
  },
  placeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, minHeight: 44 },
  preview: { height: 120, overflow: 'hidden' },
});
