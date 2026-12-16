import { useSyncExternalStore } from 'react';

// The consent modal opens after a Discord link or signup. Plain module state keeps it independent of the screen that asked.
let open = false;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
  open = value;
  listeners.forEach((l) => l());
};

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
