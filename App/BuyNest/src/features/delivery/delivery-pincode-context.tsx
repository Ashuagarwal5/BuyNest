import { createContext, type PropsWithChildren, use, useEffect, useMemo, useRef, useState } from 'react';

import { useAddresses } from '@/features/addresses/addresses-context';
import { deliveryPincode, parsePincode } from '@/features/delivery/delivery-pincode';
import { readJson, removeItem, StorageKeys, writeJson } from '@/services/storage';

type DeliveryPincodeValue = {
  /** The pincode the customer typed, kept on this phone until they sign out. */
  typed: string | null;
  /** The typed pincode, else the default saved address's. */
  pincode: string | null;
  /** Null goes back to the default saved address. */
  setTyped: (pincode: string | null) => void;
};

const DeliveryPincodeContext = createContext<DeliveryPincodeValue | null>(null);

export function DeliveryPincodeProvider({ children }: PropsWithChildren) {
  const { addresses } = useAddresses();
  const [typed, setTypedState] = useState<string | null>(null);
  const hasChanged = useRef(false);

  useEffect(() => {
    let active = true;
    readJson(StorageKeys.deliveryPincode).then((saved) => {
      // A pincode typed before the read finished wins.
      if (active && saved.ok && !hasChanged.current) setTypedState(parsePincode(saved.value));
    });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      typed,
      pincode: deliveryPincode(typed, addresses),
      setTyped: (next: string | null) => {
        hasChanged.current = true;
        setTypedState(next);
        // If the phone refuses, the pincode still works until the app closes.
        void (next === null ? removeItem(StorageKeys.deliveryPincode) : writeJson(StorageKeys.deliveryPincode, next));
      },
    }),
    [typed, addresses]
  );

  return <DeliveryPincodeContext value={value}>{children}</DeliveryPincodeContext>;
}

export function useDeliveryPincode(): DeliveryPincodeValue {
  const value = use(DeliveryPincodeContext);
  if (!value) throw new Error('useDeliveryPincode must be used inside <DeliveryPincodeProvider>');
  return value;
}
