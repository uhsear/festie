import { useEffect, useState } from 'react';

// Most drains after a reconnect finish within this, so they never raise the filled bar.
export const SYNC_BAR_DELAY_MS = 2000;

/** True once a drain has run for SYNC_BAR_DELAY_MS without a break. A changing count does not restart it. */
export function useSyncingLong(syncing: boolean): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!syncing) return;
    const timer = setTimeout(() => setLong(true), SYNC_BAR_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [syncing]);
  return syncing && long;
}
