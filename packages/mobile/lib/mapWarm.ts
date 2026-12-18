// Gated warm-up of the Map tab. Pure decisions and small module state live here; the hook in
// hooks/useMapWarm.ts feeds them live signals. Guests and weak phones never get the full warm:
// creating the WebView at cold start cost 789 ms of main thread and about 80 MB.

const GIB = 1024 ** 3;
const MIN_RAM_BYTES = { android: 5 * GIB, ios: 3.5 * GIB } as const;

/** Device RAM check shared by the full warm and the press-in warm. Unknown RAM or platform means no. */
export function ramAllowsWarm(totalMemory: number | null | undefined, os: string): boolean {
  if (os !== 'android' && os !== 'ios') return false;
  return typeof totalMemory === 'number' && totalMemory >= MIN_RAM_BYTES[os];
}

interface NetworkSnapshot {
  isConnected: boolean | null;
  type: string | null;
  isConnectionExpensive: boolean | null;
}

/** Wifi or ethernet, or a link that is neither cellular nor flagged expensive. Unknown counts as not cheap. */
export function isCheapNetwork(n: NetworkSnapshot): boolean {
  if (n.isConnected === false) return false;
  if (n.type === 'wifi' || n.type === 'ethernet') return true;
  return n.isConnectionExpensive === false && n.type !== 'cellular' && n.type !== null && n.type !== 'unknown';
}

export interface WarmGateInputs {
  signedIn: boolean;
  hasActiveCrew: boolean;
  ramOk: boolean;
  osLowPower: boolean;
  festivalLowPower: boolean;
  offline: boolean;
  archiveCached: boolean;
  network: NetworkSnapshot;
}

/** True when the Map tab may mount at idle, before anyone opens it. Every input must allow it. */
export function shouldWarmMap(i: WarmGateInputs): boolean {
  if (!i.signedIn || !i.hasActiveCrew || !i.ramOk) return false;
  if (i.osLowPower || i.festivalLowPower) return false;
  // A local archive needs no tiles from the network, so it is the only thing that may warm offline.
  if (i.archiveCached) return true;
  return !i.offline && isCheapNetwork(i.network);
}
