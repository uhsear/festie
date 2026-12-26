import { useEffect } from 'react';
import { startOfflineProbe } from '../services/offlineProbe';
import { useUIStore } from '../stores/uiStore';

export function useOffline(): void {
  const setOfflineMode = useUIStore((state) => state.setOfflineMode);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Cold-start sync: the page may have loaded while already offline (the
    // festival case — dead signal before the app is even opened), in which case
    // no 'offline' event ever fires. Seed the store from navigator.onLine so the
    // banner shows and the api-layer write queue engages from the first action.
    setOfflineMode(!navigator.onLine);

    const handleOnline = () => setOfflineMode(false);
    const handleOffline = () => setOfflineMode(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const probe = startOfflineProbe(() => document.visibilityState !== 'hidden' && navigator.onLine);
    document.addEventListener('visibilitychange', probe.check);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', probe.check);
      probe.stop();
    };
  }, [setOfflineMode]);
}
