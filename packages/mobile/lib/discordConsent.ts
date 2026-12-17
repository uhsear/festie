import { useSyncExternalStore } from 'react';

// The consent modal opens after a Discord link or signup. Plain module state keeps it independent of the screen that asked.
let open = false;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
  open = value;
  listeners.forEach((l) => l());
};

// Bumped when sharing changes from outside the settings row (the consent modal), so the row refetches.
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
