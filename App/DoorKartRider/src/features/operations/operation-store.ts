import * as SecureStore from 'expo-secure-store';

import { OperationStore } from '@/features/operations/operation-store-protocol';

/**
 * Unfinished updates live in the phone's secure store, like the sign-in, and survive sign-out: they belong to the
 * rider whose id is on them. One store for the whole app, so every change goes through its one queue.
 */
export const operationStore = new OperationStore({
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value),
  remove: (key) => SecureStore.deleteItemAsync(key),
});
