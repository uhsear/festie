import { useEffect, useState } from 'react';

// A socket drop shorter than this is routine (reconnect, tab resume), so it stays silent.
export const SOCKET_DOWN_CUE_MS = 5000;

/** Words for the cue, the same on web and mobile. */
export const SOCKET_DOWN_COPY = 'Live updates paused, reconnecting…';

/**
 * True once the live-updates socket should be up (`expected`) but has stayed down for
 * SOCKET_DOWN_CUE_MS. Each platform decides `expected` from its own stores: signed in,
 * in a festival, online, foregrounded and not connected.
 */
export function useSocketDownCue(expected: boolean): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!expected) {
      setDown(false);
      return;
    }
    const timer = setTimeout(() => setDown(true), SOCKET_DOWN_CUE_MS);
    return () => clearTimeout(timer);
  }, [expected]);
  return expected && down;
}
