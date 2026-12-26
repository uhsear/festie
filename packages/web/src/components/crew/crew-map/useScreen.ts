// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo, useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

// The browser's text size reaches the app through `rem`. No event tells that it changed, so it is read again with the size.
const read = () =>
  [innerWidth, innerHeight, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16].join();

/** The size of the window and the scale of the text in it, 1 is normal. */
export function useScreen(): { width: number; height: number; textScale: number } {
  const now = useSyncExternalStore(subscribe, read);
  return useMemo(() => {
    const [width, height, textScale] = now.split(',').map(Number) as [number, number, number];
    return { width, height, textScale };
  }, [now]);
}
