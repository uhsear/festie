import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { api } from './api';

const FIRST_WAIT_MS = 5_000;
const MAX_WAIT_MS = 5 * 60_000;

/**
 * One failed request turns `offlineMode` on, and only a later good answer turns it off. An idle app sends nothing, so
 * a change made on a patchy line would wait for the next tap. While a change waits, this asks the server for something
 * small; the good answer clears the state and drains the queue (api.ts). It asks instead of draining, because each
 * drain against a server that is down uses up one of the MAX_EDGE_RETRIES of a write.
 *
 * Every try waits twice as long as the one before, up to 5 minutes. While `isAwake` is false no timer runs: in the
 * background, and on the website also with no network at all. The app calls `check` when that changes. The phone still
 * asks in airplane mode: its network state can be wrong, and such a request fails at once.
 */
export function startOfflineProbe(isAwake: () => boolean): { check: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waitMs = FIRST_WAIT_MS;
  let asking = false;
  let stopped = false;

  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const ask = async () => {
    timer = null;
    asking = true;
    waitMs = Math.min(waitMs * 2, MAX_WAIT_MS);
    // A route outside /auth, so an expired session is renewed, as for any other request. The server marks its answer
    // no-store, so no cache can give it. A failure is the expected case and only means: ask again later.
    await api.get('/notifications/prefs').catch(() => undefined);
    asking = false;
    check();
  };

  const check = () => {
    if (stopped) return;
    const { offlineMode, pendingSync } = useUIStore.getState();
    const awake = isAwake();
    if (!awake || pendingSync === 0) waitMs = FIRST_WAIT_MS;
    if (!awake || pendingSync === 0 || !offlineMode || !useAuthStore.getState().user) clear();
    else if (!timer && !asking) timer = setTimeout(() => void ask(), waitMs);
  };

  const unsubscribe = [useUIStore.subscribe(check), useAuthStore.subscribe(check)];
  check();
  return {
    check,
    stop: () => {
      stopped = true;
      clear();
      unsubscribe.forEach((off) => off());
    },
  };
}
