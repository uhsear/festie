import { useCallback, useEffect, useRef, useState } from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { loadErrorMessage } from './loadErrorMessage';

/**
 * Load and retry state for one crew tool (packing, rides, statuses). It lives here because the
 * store's `error` is shared across crew tools. `load` must be a stable store action.
 */
export function useCrewToolLoad(crewId: string, load: (crewId: string) => Promise<unknown>, fallback: string) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by retry so the load effect (and its cancelled flag) handles the retry too.
  const [reloadKey, setReloadKey] = useState(0);
  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!crewId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    load(crewId)
      .catch((err) => {
        if (!cancelled) setLoadError(loadErrorMessage(err, fallback));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [crewId, load, fallback, reloadKey]);

  // Offline, the load fails by design; reload once back online instead of leaving the failure up.
  const offlineMode = useUIStore((s) => s.offlineMode);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const wasOffline = useRef(offlineMode);
  useEffect(() => {
    if (offlineMode) {
      wasOffline.current = true;
      return;
    }
    // Wait for the queue to drain: a reload before that could drop optimistic rows.
    if (!wasOffline.current || pendingSync > 0) return;
    wasOffline.current = false;
    if (loadError) retry();
  }, [offlineMode, pendingSync, loadError, retry]);

  return { loading, loadError, retry };
}
