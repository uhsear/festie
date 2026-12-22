import { useSyncExternalStore } from 'react';

// The consent modal opens after a Discord link or signup. Plain module state keeps it independent of the screen that asked.
let open = false;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
  open = value;
  listeners.forEach((l) => l());
};

// Bumped after every change to Discord sharing, so the settings row and the privacy summary both refetch.
let sharingVersion = 0;
export const notifyDiscordSharingChanged = () => {
  sharingVersion += 1;
  listeners.forEach((l) => l());
};

export function useDiscordSharingVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => sharingVersion,
  );
}

export const requestDiscordConsent = () => set(true);
export const closeDiscordConsent = () => set(false);

export function useDiscordConsentOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => open,
  );
}
