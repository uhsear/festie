import { useEffect, useState } from 'react';
import { duration } from '@festie/shared/tokens';
import { useMediaQuery } from './useMediaQuery';

/**
 * Keeps an anchored menu mounted for the exit of `.menu-pop` after `open` turns false, unmounting at once under
 * reduced motion. Make the leaving panel inert, and aria-hidden so it is out of the accessibility tree.
 */
export function useExit(open: boolean) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [lingering, setLingering] = useState(open);
  if (open && !lingering) setLingering(true);
  useEffect(() => {
    if (open || !lingering) return;
    const id = setTimeout(() => setLingering(false), duration.fast);
    return () => clearTimeout(id);
  }, [open, lingering]);
  return { mounted: open || (lingering && !reduced), state: open ? 'open' : 'closed' };
}
