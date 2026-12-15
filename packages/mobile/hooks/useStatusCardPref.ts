import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Device-local switch for the Android sticky card and the iOS Live Activity/widget.
// Not synced to the server: the card is a per-device surface.
const KEY = 'festie.statusCard.enabled';

// null = not yet read from storage. Callers treat that as off so a saved "off"
// never flashes the card on at launch.
let value: boolean | null = null;
let loading = false;
const listeners = new Set<() => void>();

function emit(next: boolean) {
  value = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function setStatusCardEnabled(next: boolean): void {
  emit(next);
  AsyncStorage.setItem(KEY, next ? 'true' : 'false').catch(() => {});
}

/** Returns the saved choice (default on), or null until storage has been read. */
export function useStatusCardPref(): boolean | null {
  useEffect(() => {
    if (value !== null || loading) return;
    loading = true;
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (value === null) emit(v !== 'false');
      })
      .catch(() => {
        if (value === null) emit(true);
      })
      .finally(() => {
        loading = false;
      });
  }, []);
  return useSyncExternalStore(subscribe, () => value, () => value);
}
