import { cartProductKey } from '@/features/cart/product-pack';
import { useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, type ScrollViewInstance, StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PriceSummary } from '@/components/ui/price-summary';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { Spacing } from '@/constants/theme';
import {
  isSameAddress,
  MAX_SAVED_ADDRESSES,
  type SavedAddress,
  toCheckoutDetails,
} from '@/features/addresses/address-types';
import { useAddresses } from '@/features/addresses/addresses-context';
import { useCart } from '@/features/cart/cart-context';
import { useAuth } from '@/features/auth/auth-context';
import {
  type CheckoutDetails,
  type CheckoutErrors,
  type CheckoutField,
  emptyCheckoutDetails,
  hasErrors,
  normalizeMobileNumber,
  pinFields,
  validateCheckoutDetails,
} from '@/features/checkout/checkout-details';
import { loadSavedCheckoutDetails, saveCheckoutDetails } from '@/features/checkout/checkout-storage';
import { AddressForm } from '@/features/checkout/components/address-form';
import { CouponSection } from '@/features/checkout/components/coupon-section';
import { ServiceabilityNotice } from '@/features/checkout/components/serviceability-notice';
import { useDeliveryCheck } from '@/features/checkout/use-delivery-check';
import { type CouponState, judgeCoupon, recallCoupon, rememberCoupon } from '@/features/checkout/coupons';
import { PaymentMethodSection } from '@/features/checkout/components/payment-method-section';
import { SavedAddressPicker } from '@/features/checkout/components/saved-address-picker';
import { useDeliveryPincode } from '@/features/delivery/delivery-pincode-context';
import { OrderItemRow } from '@/features/orders/components/order-item-row';
import { UnconfirmedOrderNotice } from '@/features/orders/components/unconfirmed-order-notice';
import { useOrders } from '@/features/orders/order-context';
import { useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { type ApiError, toApiError } from '@/services/api/api-error';
import type { Account } from '@/services/api/auth-api';
import { fetchDeliveryAreas } from '@/services/api/catalog-api';
import { fetchCheckoutQuote, fetchOfferedCoupons } from '@/services/api/checkout-api';
import type { PaymentMethod } from '@/types/order';
import { formatCurrency } from '@/utils/money';
import {
  calculateOrderTotals,
  getAmountToFreeDelivery,
  getAmountToMinimumOrder,
} from '@/utils/pricing';

// The only method for now; this becomes state once there is more than one to choose from.
const PAYMENT_METHOD: PaymentMethod = 'COD';
const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

/**
 * Turns a DEFINITE refusal into what the customer should read and do next. An unknown
 * outcome never reaches here: it is shown by the unconfirmed-order notice instead, which
 * must not say the order failed.
 */
function describeSubmitError(error: ApiError): string {
  switch (error.code) {
    case 'CATALOG_CHANGED':
    case 'QUANTITY_LIMIT':
    case 'OUT_OF_STOCK':
    case 'PRODUCT_UNAVAILABLE':
    case 'PRODUCT_NOT_FOUND':
      return `${error.message} Please go back and update your bag.`;
    case 'MINIMUM_ORDER_NOT_MET': {
      const details = error.details as { shortfallPaise?: unknown } | undefined;
      return typeof details?.shortfallPaise === 'number'
        ? `Add ${formatCurrency(details.shortfallPaise)} more to reach the minimum order for this area.`
        : error.message;
    }
    default:
      return error.message;
  }
}

export function CheckoutScreen() {
  const { state, retrySession } = useAuth();
  const router = useRouter();
  if (state.status === 'loading') return <Screen edges={SCREEN_EDGES}><LoadingState /></Screen>;
  if (state.status === 'error') return <Screen edges={SCREEN_EDGES}><ErrorState error={state.error} onRetry={retrySession} /></Screen>;
  if (state.status === 'signedOut') {
    return (
      <Screen edges={SCREEN_EDGES}>
        <EmptyState icon="account" title={state.reason === 'expired' ? 'Your sign-in has ended' : 'Login required'}
          message="Please log in or create an account to continue with your order."
          actionLabel="Login" onAction={() => router.push({ pathname: '/sign-in', params: { next: 'checkout' } })} />
        <PrimaryButton title="Create account" variant="secondary" onPress={() => router.push({ pathname: '/register', params: { next: 'checkout' } })} />
        <PrimaryButton title="Continue shopping" variant="secondary" onPress={() => router.dismissTo('/')} />
      </Screen>
    );
  }
  return <ValidatedCheckout key={state.token} token={state.token} />;
}

function ValidatedCheckout({ token }: { token: string }) {
  const { validateSession } = useAuth();
  const session = useApiData(`checkout-session:${token}`, (signal) => validateSession(signal));
  if (session.status === 'loading') return <Screen edges={SCREEN_EDGES}><LoadingState /></Screen>;
  if (session.status === 'error') return <Screen edges={SCREEN_EDGES}><ErrorState error={session.error} onRetry={session.reload} /></Screen>;
  return <CheckoutForm account={session.data.account} token={token} />;
}

function CheckoutForm({ account, token }: { account: Account | null; token: string }) {
  const theme = useTheme();
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const { lines, subtotal, isHydrated, clearIfMatches, refreshProducts } = useCart();
  const { submitOrder, pending, pendingReady, isSubmitting } = useOrders();
  const areaList = useApiData('delivery-areas', fetchDeliveryAreas);
  const { addresses, isHydrated: addressesReady, error: addressesError, reload: reloadAddresses, add: addAddress } = useAddresses();

  const { typed: typedPincode } = useDeliveryPincode();
  const [details, setDetails] = useState<CheckoutDetails>(emptyCheckoutDetails);
  const [touched, setTouched] = useState<Partial<Record<CheckoutField, boolean>>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The saved address in use, or null while the customer types a different one.
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [saveForLater, setSaveForLater] = useState(true);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [editSavedAddress, setEditSavedAddress] = useState(false);

  const [chosenCoupon, setChosenCoupon] = useState(() => recallCoupon(token));
  // A code the shop turned down: shown with its reason, but not sent again and again.
  const [refusedCoupon, setRefusedCoupon] = useState<{ code: string; message: string } | null>(null);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const hasEdited = useRef(false);
  const hasAppliedDefault = useRef(false);
  const isActive = useRef(true);
  useEffect(() => {
    isActive.current = true;
    return () => { isActive.current = false; };
  }, []);

  useEffect(() => {
    if (account) return;
    let isActive = true;
    loadSavedCheckoutDetails().then((saved) => {
      if (isActive && saved && !hasEdited.current && !hasAppliedDefault.current) {
        setDetails(saved);
      }
    });
    return () => {
      isActive = false;
    };
  }, [account]);

  // Once the saved addresses are read, start from the default one (unless the customer has begun typing).
  const applyDefaultAddress = useEffectEvent(() => {
    const preferred = addresses.find((address) => address.isDefault);
    if (preferred && !hasEdited.current) {
      hasAppliedDefault.current = true;
      setDetails(toCheckoutDetails(preferred));
      setSelectedAddressId(preferred.id);
    } else if (account && !hasEdited.current) {
      setDetails((current) => ({
        ...current,
        fullName: account.fullName ?? '',
        phone: account.mobile ?? '',
        pincode: current.pincode || (typedPincode ?? ''),
      }));
    }
  });
  useEffect(() => {
    if (addressesReady) {
      applyDefaultAddress();
    }
  }, [addressesReady, addresses]);

  // The summary below is an estimate, so start it from current prices and stock.
  const refreshCart = useEffectEvent(() => {
    refreshProducts();
  });
  useEffect(() => {
    if (isHydrated) {
      refreshCart();
    }
  }, [isHydrated]);

  // Whether DoorKart delivers to the pincode typed so far, and the area the server finds for it. Customers no longer
  // pick an area; the server decides again when the order is placed.
  const deliveryCheck = useDeliveryCheck(details.pincode, details.pin);
  const checkedArea = deliveryCheck.status === 'success' && deliveryCheck.data?.serviceable ? deliveryCheck.data.area : null;

  // The server's own price for this cart and address: what the order will really cost. Asked again whenever the cart
  // or a complete pincode changes; the app's own figure below is only shown while this loads or if it fails.
  const quoteItems = lines.map((line) => ({ productId: line.product.id, ...(line.product.variantId ? { variantId: line.product.variantId } : {}), quantity: line.quantity }));
  const quotePincode = checkedArea && /^[1-9]\d{5}$/.test(details.pincode.trim()) ? details.pincode.trim() : undefined;
  const quotePin = details.pin ? { latitude: details.pin.latitude, longitude: details.pin.longitude } : {};
  // The coupons on offer. A server without coupons, or no answer, only means there is no coupon box.
  const offers = useApiData(`checkout-coupons:${token}`, (signal) => fetchOfferedCoupons(token, signal));
  const couponCode = offers.status === 'success' && refusedCoupon?.code !== chosenCoupon ? chosenCoupon : '';
  const quoteKey = quotePincode && quoteItems.length > 0 ? JSON.stringify([quotePincode, quotePin, quoteItems, couponCode]) : 'none';
  const quote = useApiData(`checkout-quote:${quoteKey}`, (signal) =>
    quotePincode && quoteItems.length > 0
      ? fetchCheckoutQuote({ pincode: quotePincode, ...quotePin, items: quoteItems }, couponCode ? { code: couponCode, token } : null, signal)
      : Promise.resolve(null)
  );
  const serverQuote = quote.status === 'success' ? quote.data : null;
  const coupon: CouponState = refusedCoupon ? { status: 'problem', message: refusedCoupon.message } : judgeCoupon(couponCode, serverQuote?.coupon);
  // Too small a cart can still grow, so that code is kept; any other refusal is final and must not be asked again.
  const couponProblem = couponCode ? serverQuote?.coupon?.problem : null;
  if (couponProblem && couponProblem.reason !== 'MINIMUM_ORDER' && refusedCoupon?.code !== couponCode) {
    setRefusedCoupon({ code: couponCode, message: couponProblem.message });
  }

  const chooseCoupon = (code: string) => {
    setChosenCoupon(code);
    setRefusedCoupon(null);
    setSubmitError(null);
  };
  useEffect(() => {
    rememberCoupon(token, refusedCoupon ? '' : chosenCoupon);
  }, [token, chosenCoupon, refusedCoupon]);

  // Nothing is shown (or sent) until the device has been checked for an unconfirmed order.
  if (!isHydrated || !pendingReady || !addressesReady || areaList.status === 'loading') {
    return (
      <Screen edges={SCREEN_EDGES}>
        <LoadingState />
      </Screen>
    );
  }

  if (lines.length === 0 && !isSubmitting && !isSavingAddress) {
    return (
      <Screen edges={SCREEN_EDGES}>
        {/* The cart can be empty while an earlier order is still unconfirmed. */}
        <View style={styles.emptyNotice}>
          <UnconfirmedOrderNotice navigation="replace" />
        </View>
        <EmptyState
          icon="cart"
          title="Your bag is empty"
          message="Add some products before checking out."
          actionLabel="Start shopping"
          onAction={() => router.dismissTo('/')}
        />
      </Screen>
    );
  }

  // Charges and minimums come from the server, so checkout cannot continue without them.
  if (areaList.status === 'error') {
    return (
      <Screen edges={SCREEN_EDGES}>
        <ErrorState error={areaList.error} onRetry={areaList.reload} />
      </Screen>
    );
  }
  if (addressesError) return <Screen edges={SCREEN_EDGES}><ErrorState error={addressesError} onRetry={reloadAddresses} /></Screen>;

  // The area the server found for this pincode (null until the check answers, or when DoorKart does not deliver there).
  const selectedArea = checkedArea ?? undefined;
  const notServed = deliveryCheck.status === 'success' && deliveryCheck.data !== null && !deliveryCheck.data.serviceable;
  const pricedLines = lines.map((line) => ({
    unitPrice: line.product.sellingPrice,
    quantity: line.quantity,
    deliveryMode: line.product.policy?.deliveryMode,
    deliveryCharge: line.product.policy?.deliveryCharge,
  }));
  // The server's figure when it has answered; the app's own estimate only until then (or when offline).
  const estimate = selectedArea ? (serverQuote?.totals ?? calculateOrderTotals(pricedLines, selectedArea)) : null;
  const isServerTotal = serverQuote !== null;

  const errors = validateCheckoutDetails(details);
  const visibleErrors: CheckoutErrors = {};
  for (const field of Object.keys(errors) as CheckoutField[]) {
    if (hasSubmitted || touched[field]) {
      visibleErrors[field] = errors[field];
    }
  }

  const updateDetails = (changes: Partial<CheckoutDetails>) => {
    hasEdited.current = true;
    // Typing over a saved address makes it a different address.
    setSelectedAddressId(null);
    setSubmitError(null);
    setDetails((current) => ({ ...current, ...changes }));
  };

  const selectSavedAddress = (address: SavedAddress) => {
    setEditSavedAddress(false);
    hasEdited.current = true;
    setSubmitError(null);
    setDetails(toCheckoutDetails(address));
    setSelectedAddressId(address.id);
  };

  const useDifferentAddress = () => {
    hasEdited.current = true;
    setSubmitError(null);
    setSelectedAddressId(null);
    setDetails({ ...emptyCheckoutDetails, fullName: details.fullName, phone: details.phone });
  };

  const handlePlaceOrder = async () => {
    if (isSavingAddress || isSubmitting) return;
    setHasSubmitted(true);
    const mobile = normalizeMobileNumber(details.phone);
    if (hasErrors(errors) || mobile === null) {
      setSubmitError('Please fix the highlighted details above.');
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    // The server's answer for this pincode. If it could not be checked (offline), the order itself is checked.
    if (notServed) {
      setSubmitError(deliveryCheck.data?.message ?? 'We do not deliver to this pincode yet.');
      return;
    }
    // The app's own estimate knows nothing about coupons, so with one chosen only the shop's total may be sent.
    if (coupon.status === 'unconfirmed') {
      if (quote.status === 'error') quote.reload();
      setSubmitError(quote.status === 'loading' ? 'Checking your coupon. Please try again in a moment.' : 'Your coupon could not be checked. Try again, or remove it to order without it.');
      return;
    }
    setSubmitError(null);

    // Only what the customer chose is sent. Prices, totals and the delivery charge are
    // worked out by the server from its own data. The orders context saves this request
    // on the device before sending it, and allows one request at a time.
    const result = await submitOrder({
      customer: { fullName: details.fullName.trim(), mobile },
      address: {
        addressLine1: details.addressLine1.trim(),
        addressLine2: details.addressLine2.trim(),
        landmark: details.landmark.trim(),
        city: details.city.trim(),
        pincode: details.pincode.trim(),
        ...(details.state.trim() ? { state: details.state.trim() } : {}),
        ...(details.deliveryInstructions.trim() ? { deliveryInstructions: details.deliveryInstructions.trim() } : {}),
        ...pinFields(details.pin),
      },
      items: lines.map((line) => ({ productId: line.product.id, ...(line.product.variantId ? {variantId:line.product.variantId} : {}), quantity: line.quantity })),
      paymentMethod: PAYMENT_METHOD,
      ...(coupon.status === 'applied' ? { couponCode } : {}),
      ...(estimate ? { expectedTotalPaise: estimate.grandTotal } : {}),
    });

    if (result.ok) {
      if (coupon.status === 'applied') rememberCoupon(token, '');
      if (!isActive.current) { clearIfMatches(result.cartFingerprint); return; }
      // Losing the remembered details only costs convenience, so this is not awaited.
      if (!account) saveCheckoutDetails(details);
      // A new address the customer chose to keep joins the address book (once, and within the limit).
      if (
        saveForLater &&
        selectedAddressId === null &&
        addresses.length < MAX_SAVED_ADDRESSES &&
        !addresses.some((address) => isSameAddress(address, details))
      ) {
        setIsSavingAddress(true);
        try {
          await addAddress({
            ...details,
            phone: mobile,
            deliveryAreaId: null,
            label: addresses.length === 0 ? 'Home' : 'Other',
            isDefault: addresses.length === 0,
          });
        } catch (error) {
          if (isActive.current) Alert.alert('Order placed', `Your order is confirmed, but the address could not be saved. ${toApiError(error).message}`);
        } finally {
          if (isActive.current) setIsSavingAddress(false);
        }
      }
      if (!isActive.current) { clearIfMatches(result.cartFingerprint); return; }
      // replace, not push: Back from the success screen must never return to this form.
      router.replace({ pathname: '/order-success/[id]', params: { id: result.order.orderNumber } });
      // Only the cart this order was made from is cleared, never a newer one.
      clearIfMatches(result.cartFingerprint);
      return;
    }

    switch (result.kind) {
      case 'AUTH_REQUIRED':
        setSubmitError('Sign in to the account used for your earlier order, then retry. Your pending order has been kept.');
        return;
      case 'BUSY':
      case 'NOTHING_PENDING':
        // A request is already on its way (a double tap); nothing to add.
        return;
      case 'UNRESOLVED_ATTEMPT':
        setSubmitError('Please confirm your earlier order first: tap Retry order above.');
        scrollRef.current?.scrollTo({ y: 0, animated: true });
        return;
      case 'UNKNOWN':
        // Not a failure: the order may exist. The notice at the top explains and offers a
        // safe retry, so bring it into view.
        scrollRef.current?.scrollTo({ y: 0, animated: true });
        return;
      case 'FAILED': {
        // The server refused the order, so nothing was created and the customer can adjust.
        setSubmitError(describeSubmitError(result.error));
        const { code } = result.error;
        if (code === 'CATALOG_CHANGED' || code === 'QUANTITY_LIMIT' || code === 'OUT_OF_STOCK' || code === 'PRODUCT_UNAVAILABLE' || code === 'PRODUCT_NOT_FOUND') {
          refreshProducts();
        }
        if (code === 'COUPON_NOT_VALID') {
          // The order was refused, not placed without the coupon: show the total without it before the next tap.
          setRefusedCoupon({ code: couponCode, message: result.error.message });
          setSubmitError(`${result.error.message} Check the total without it, then place the order again.`);
        }
        if (code === 'PRICE_CHANGED') {
          // The server says what the total is now: show it, and price the cart again, so the next tap sends it.
          const changed = result.error.details as { grandTotalPaise?: unknown } | undefined;
          if (typeof changed?.grandTotalPaise === 'number') {
            setSubmitError(`The total is now ${formatCurrency(changed.grandTotalPaise)}. Check the price details, then place the order again.`);
          }
          refreshProducts();
          areaList.reload();
          quote.reload();
        }
        if (code === 'DELIVERY_AREA_UNAVAILABLE' || code === 'DELIVERY_AREA_NOT_FOUND') {
          areaList.reload();
        }
        return;
      }
    }
  };
  const minimumShortfall = serverQuote?.minimumOrderShortfall ?? (selectedArea ? getAmountToMinimumOrder(subtotal, selectedArea) : 0);
  const freeDeliveryShortfall = serverQuote ? (serverQuote.amountToFreeDelivery ?? 0) : selectedArea ? getAmountToFreeDelivery(subtotal, selectedArea, pricedLines) : 0;

  return (
    <Screen edges={SCREEN_EDGES}>
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
        style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          <UnconfirmedOrderNotice navigation="replace" />
          <View>
            <AppText variant="heading">Almost there</AppText>
            <AppText variant="caption" color="textSecondary">Confirm your delivery details and pay cash when your order arrives.</AppText>
          </View>

          {addresses.length > 0 ? (
            <SavedAddressPicker
              addresses={addresses}
              selectedId={selectedAddressId}
              onSelect={selectSavedAddress}
              onUseDifferent={useDifferentAddress}
            />
          ) : null}

          {selectedAddressId && !editSavedAddress && !hasErrors(visibleErrors) ? (
            <SectionCard title="Delivery contact">
              <AppText variant="bodyStrong">{details.fullName}</AppText>
              <AppText color="textSecondary">{details.phone}</AppText>
              <PrimaryButton title="Edit contact or address" size="small" variant="secondary" onPress={() => setEditSavedAddress(true)} />
            </SectionCard>
          ) : <AddressForm
            compact
            details={details}
            errors={visibleErrors}
            onChange={(field, value) => updateDetails({ [field]: value })}
            onBlur={(field) => setTouched((current) => ({ ...current, [field]: true }))}
            onPinChange={updateDetails}
          />}

          <ServiceabilityNotice check={deliveryCheck} />
          {selectedArea && minimumShortfall > 0 ? (
            <AppText variant="caption" color="danger">
              Minimum order for {selectedArea.name} is{' '}
              {formatCurrency(selectedArea.minimumOrder ?? 0)}. Add{' '}
              {formatCurrency(minimumShortfall)} more to place this order.
            </AppText>
          ) : null}

          {selectedAddressId === null && addresses.length < MAX_SAVED_ADDRESSES ? (
            <View style={styles.saveRow}>
              <View style={styles.flex}>
                <AppText variant="bodyStrong">Save this address for next time</AppText>
                <AppText variant="caption" color="textSecondary">
                  Pick it at checkout without typing again.
                </AppText>
              </View>
              <Switch
                accessibilityLabel="Save this address for next time"
                value={saveForLater}
                onValueChange={setSaveForLater}
                trackColor={{ true: theme.primary, false: theme.border }}
              />
            </View>
          ) : null}

          <SectionCard title="Your order">
            <PrimaryButton title="Edit bag" variant="secondary" size="small" onPress={() => router.back()} />
            {lines.map((line) => (
              <View key={cartProductKey(line.product)} style={styles.line}>
                <OrderItemRow
                  name={line.product.name}
                  quantity={line.quantity}
                  unitPrice={line.product.sellingPrice}
                  lineTotal={line.lineTotal}
                />
                {line.issue ? (
                  <AppText variant="captionStrong" color="danger">
                    {line.issue}
                  </AppText>
                ) : null}
              </View>
            ))}
          </SectionCard>

          <SectionCard title="Pay on delivery">
            <PaymentMethodSection method={PAYMENT_METHOD} />
          </SectionCard>

          <SectionCard title="Price details">
            {offers.status === 'success' ? (
              <CouponSection
                offers={offers.data.filter((offer) => offer.code !== refusedCoupon?.code)}
                subtotal={subtotal}
                code={couponCode}
                coupon={coupon}
                isChecking={quote.status === 'loading' && quoteKey !== 'none'}
                disabled={isSubmitting || isSavingAddress}
                onApply={chooseCoupon}
                onRemove={() => chooseCoupon('')}
              />
            ) : null}
            {estimate ? (
              <>
                <PriceSummary totals={estimate} couponCode={coupon.status === 'applied' ? couponCode : null} />
                {freeDeliveryShortfall > 0 && estimate.deliveryCharge > 0 ? (
                  <AppText variant="caption" color="textSecondary">
                    Add {formatCurrency(freeDeliveryShortfall)} more for free delivery.
                  </AppText>
                ) : null}
                {serverQuote && serverQuote.customItems.length > 0 && serverQuote.totals.deliveryCharge > 0 ? (
                  <AppText variant="caption" color="textSecondary">
                    {`Delivery includes ${serverQuote.customItems.map((item) => `${item.productName} (${formatCurrency(item.charge)})`).join(', ')}: ${serverQuote.customItems.length === 1 ? 'its own charge applies' : 'their own charge applies'} even with free delivery.`}
                  </AppText>
                ) : null}
                <AppText variant="caption" color="textSecondary">
                  {isServerTotal
                    ? 'Prices checked with the shop just now. One delivery charge per order.'
                    : quote.status === 'error'
                      ? 'Estimate: the shop could not be reached to check prices. The final amount is confirmed when you place the order.'
                      : 'Checking prices with the shop…'}
                </AppText>
              </>
            ) : (
              <>
                <View style={styles.row}>
                  <AppText color="textSecondary">Subtotal</AppText>
                  <AppText>{formatCurrency(subtotal)}</AppText>
                </View>
                <AppText variant="caption" color="textSecondary">
                  Select a delivery area to see the delivery charge and total.
                </AppText>
              </>
            )}
          </SectionCard>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {submitError ? (
            <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">
              {submitError}
            </AppText>
          ) : null}
          <View style={styles.footerRow}>
            <View>
              <AppText variant="caption" color="textSecondary">
                {estimate ? 'Estimated total' : 'Subtotal'}
              </AppText>
              <AppText variant="heading">{formatCurrency(estimate?.grandTotal ?? subtotal)}</AppText>
            </View>
            <View style={styles.flex}>
              <PrimaryButton
                title="Place order · COD"
                loading={isSubmitting || isSavingAddress}
                // A new order cannot be sent while an earlier one is unconfirmed.
                disabled={notServed || pending !== null}
                onPress={handlePlaceOrder}
              />
            </View>
          </View>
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
  saveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.one,
  },
  emptyNotice: {
    padding: Spacing.three,
  },
  line: {
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footer: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.four,
  },
});
