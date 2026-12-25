import { useEffect, useRef, useState } from 'react';
import BrandMark from '../brand/BrandMark';
import { prefersReducedMotion } from '../../lib/reducedMotion';
import { cn } from '../../lib/utils';

/** A wait shorter than this shows no flag, so a quick page opens with no loader. */
const FLAG_WAIT_MS = 300;

/**
 * The flag that waves while a whole page loads. Its place is there at once. It stands still with reduced motion and in
 * low-power mode, and when its code cannot load. Decorative: the caller says "Loading".
 */
export default function WavingFlag({ className }: { className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    // A timer, not a CSS delay: reduced motion sets every CSS delay to 0.
    const timer = setTimeout(() => {
      setShown(true);
      if (prefersReducedMotion() || document.documentElement.hasAttribute('data-low-power')) return;
      import('../../lib/waveFlag').then(
        ({ waveFlag }) => {
          const path = box.current?.querySelector('path');
          if (live && path) stop = waveFlag(path);
        },
        () => undefined, // offline: the still flag says enough
      );
    }, FLAG_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
      stop?.();
    };
  }, []);
  return (
    <span ref={box} aria-hidden="true" className={cn('inline-flex', !shown && 'invisible', className)}>
      <BrandMark size={48} />
    </span>
  );
}
