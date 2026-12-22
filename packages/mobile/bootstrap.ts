// Bootstrap side effects that MUST run before any @festie/shared store is
// created. Zustand-persist hydrates a store at creation time (i.e. when its
// module is first imported), reading from whatever getStorage() returns then.
// If AsyncStorage isn't configured yet, hydration reads the noop adapter and
// the persisted auth token is lost on every cold start (user gets logged out).
//
// This module is imported FIRST in app/_layout.tsx so configureStorage runs
// before the stores barrel is evaluated.
// Pinned to 3.x (the 1.6.0 native line) while Expo SDK 58 bundles 2.x, so the package is in
// expo.install.exclude. Expo Go ships the 2.x native module and cannot run this app; use a dev client.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { configureStorage, configureSecureStorage } from '@festie/shared/platform';
import { createDedupeStorage } from './lib/dedupeStorage';

// Skips persisted-store writes whose text did not change (7 native writes per pick tap become 2).
configureStorage(createDedupeStorage(AsyncStorage));

// Credentials (the session bearer token) live in the OS Keychain/Keystore via
// expo-secure-store rather than plaintext AsyncStorage. The authStore's split
// PersistStorage routes userToken/adminToken here; everything else stays in
// AsyncStorage. SecureStore is async + capped at ~2KB/value (fine for a token).
// Every auth-store set() writes or deletes both tokens, so unchanged ones are skipped here too.
configureSecureStorage(createDedupeStorage({
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value).then(() => undefined),
  removeItem: (key) => SecureStore.deleteItemAsync(key).then(() => undefined),
}));
