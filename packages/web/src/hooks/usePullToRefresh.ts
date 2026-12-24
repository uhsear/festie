import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { duration, easing } from '@festie/shared/tokens';
import { useHaptics } from './useHaptics';
import { useMediaQuery } from './useMediaQuery';

const AXIS_LOCK_PX = 8;
/** Where the content waits while the data loads: the 40px disc with 8px above and below it. */
const REST_PX = 56;
/** Share of the finger's travel that the content follows past the threshold. */
const OVERPULL = 0.35;
/** A faster refresh still shows the spinner this long, so it does not flash. */
const MIN_SPIN_MS = 400;
/** A request that hangs must not leave the page pushed down. */
const MAX_SPIN_MS = 10_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface UsePullToRefreshReturn {
  /** 0 at rest, 1 during a pull. The live distance is the --pull variable on the indicator, so a pull does not render. */
  pullProgress: number;
  isRefreshing: boolean;
  /** Props of the positioned element that moves with the finger. */
  bind: { ref: React.RefObject<HTMLDivElement | null> };
  /** The indicator. It gets --pull: 0 at rest, 1 when a release refreshes. */
  indicatorRef: React.RefObject<HTMLDivElement | null>;
}

interface UsePullToRefreshProps {
  /**
   * Threshold in pixels to trigger refresh (default: 80)
   */
  threshold?: number;
  /**
   * Reloads the screen's data. A rejection only ends the spinner here, so the caller's store must record the failure.
   */
  onRefresh: () => void | Promise<unknown>;
}

/**
 * Pull-to-refresh hook
 * The content follows a downward drag that starts with every scroller at its top. A release past the
 * threshold calls onRefresh and holds the content open until the promise settles.
 *
 * The content moves with `top`, not a transform: a transform would make it the containing block of the
 * fixed buttons inside it (Grid's zoom pill and Jump to now), and they would jump up the screen.
 * shortcut: on a touch laptop with always-visible scrollbars, the offset gives Picks a 10px page scrollbar
 * during a pull. Clip the page wrapper (PageTransition) if that matters.
 *
 * @param props - Configuration object
 * @param props.threshold - Pixel distance to trigger refresh (default: 80)
 * @param props.onRefresh - Reloads the screen's data
 *
 * @example
 * const { pullProgress, isRefreshing, bind, indicatorRef } = usePullToRefresh({
 *   onRefresh: () => selectFestival(festivalId),
 * });
 * return (
 *   <>
 *     <PullRefreshIndicator ref={indicatorRef} progress={pullProgress} isRefreshing={isRefreshing} />
 *     <div {...bind} className="relative overscroll-none">...</div>
 *   </>
 * );
 */
export function usePullToRefresh({ threshold = 80, onRefresh }: UsePullToRefreshProps): UsePullToRefreshReturn {
  const { select } = useHaptics();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [phase, setPhase] = useState<'idle' | 'pulling' | 'refreshing'>('idle');

  const contentRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef({
    // idle: not armed; armed: finger down, direction undecided; pulling: vertical lock
    stage: 'idle' as 'idle' | 'armed' | 'pulling',
    startX: 0,
    startY: 0,
    /** Pull distance at the axis lock: above 0 when the finger catches moving or waiting content. */
    base: 0,
    /** The finger holds content that has to go back to its place on release. */
    held: false,
    ticked: false,
    /** The pull began during a load, so its release never starts another one. */
    duringLoad: false,
  });
  /** Pull distance in finger pixels, before the overpull resistance. */
  const pulledRef = useRef(0);
  const loadingRef = useRef(false);
  const settlingRef = useRef<Animation[]>([]);

  const show = (pulled: number) => {
    pulledRef.current = pulled;
    const offset = pulled <= threshold ? pulled : threshold + (pulled - threshold) * OVERPULL;
    if (contentRef.current) contentRef.current.style.top = offset > 0 && !reducedMotion ? `${offset}px` : '';
    indicatorRef.current?.style.setProperty('--pull', String(Math.min(pulled / threshold, 1)));
  };

  /** Stops a running settle where it is on the screen. */
  const grab = () => {
    if (!contentRef.current || settlingRef.current.length === 0) return;
    const offset = reducedMotion ? pulledRef.current : parseFloat(getComputedStyle(contentRef.current).top) || 0;
    for (const animation of settlingRef.current) animation.cancel();
    settlingRef.current = [];
    gestureRef.current.held = true;
    show(offset <= threshold ? offset : threshold + (offset - threshold) / OVERPULL);
  };

  const settle = (to: number) => {
    const content = contentRef.current;
    const indicator = indicatorRef.current;
    if (!content) return;
    grab();
    const top = content.style.top || '0px';
    const opacity = indicator && getComputedStyle(indicator).opacity;
    show(to);
    const timing = { duration: duration.med, easing: easing.out.css };
    const move = content.animate([{ top }, { top: content.style.top || '0px' }], timing);
    settlingRef.current = [move];
    if (indicator && opacity) {
      settlingRef.current.push(indicator.animate([{ opacity }, { opacity: getComputedStyle(indicator).opacity }], timing));
    }
    move.onfinish = () => {
      settlingRef.current = [];
      if (to === 0) setPhase('idle');
    };
  };

  const refresh = async () => {
    loadingRef.current = true;
    setPhase('refreshing');
    settle(REST_PX);
    const load = (async () => onRefresh())();
    await Promise.race([Promise.allSettled([load, wait(MIN_SPIN_MS)]), wait(MAX_SPIN_MS)]);
    loadingRef.current = false;
    // A finger that still holds the content closes it on release.
    if (gestureRef.current.stage === 'pulling') setPhase('pulling');
    else settle(0);
  };

  const release = () => {
    const gesture = gestureRef.current;
    gesture.stage = 'idle';
    if (gesture.held) settle(loadingRef.current ? REST_PX : 0);
    gesture.held = false;
  };

  const handleTouchStart = useEffectEvent((e: TouchEvent) => {
    const gesture = gestureRef.current;
    const touch = e.touches[0];
    // A second finger does not start or restart a pull
    if (!touch || e.touches.length > 1) return;
    gesture.stage = 'idle';
    // On a zoomed page a drag pans the view
    if ((window.visualViewport?.scale ?? 1) > 1) return;
    // Any scrolled box on the way up owns the gesture. On Now & Next the scroller is above the wrapper.
    for (let el = e.target as Element | null; el; el = el.parentElement) {
      if (el.scrollTop > 0) return;
    }
    grab();
    gesture.startX = touch.clientX;
    gesture.startY = touch.clientY;
    gesture.stage = 'armed';
  });

  const handleTouchMove = useEffectEvent((e: TouchEvent) => {
    const gesture = gestureRef.current;
    const touch = e.touches[0];
    if (!touch || gesture.stage === 'idle') return;

    if (gesture.stage === 'armed') {
      // Two fingers are a pinch zoom
      if (e.touches.length > 1) {
        release();
        return;
      }
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;
      if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return;
      // Horizontal or upward drags belong to the content, not to refresh
      if (Math.abs(dx) > Math.abs(dy) || dy <= 0) {
        release();
        return;
      }
      grab(); // A refresh can end, and start to close, under a finger that has not moved yet
      // The pull counts from here, so the content does not snap by the lock distance.
      gesture.startY = touch.clientY;
      gesture.base = pulledRef.current;
      gesture.ticked = false;
      gesture.held = true;
      gesture.duringLoad = loadingRef.current;
      gesture.stage = 'pulling';
      if (!gesture.duringLoad) flushSync(() => setPhase('pulling')); // The indicator must exist in this frame
    }

    // Keeps the browser from taking the touch for a scroll, which would end the pull
    if (e.cancelable) e.preventDefault();
    const pulled = Math.max(0, gesture.base + touch.clientY - gesture.startY);
    if (pulled >= threshold && !gesture.ticked && !gesture.duringLoad) {
      gesture.ticked = true;
      select();
    }
    show(pulled);
  });

  const handleTouchEnd = useEffectEvent(() => {
    const gesture = gestureRef.current;
    if (gesture.stage === 'pulling' && pulledRef.current >= threshold && !gesture.duringLoad) {
      gesture.stage = 'idle';
      gesture.held = false;
      void refresh();
    } else {
      release();
    }
  });

  const handleTouchCancel = useEffectEvent(release);

  // Native listeners: React registers touchmove as passive, and a passive pull cannot stop the browser's own.
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const controller = new AbortController();
    const { signal } = controller;
    content.addEventListener('touchstart', (e) => handleTouchStart(e), { passive: true, signal });
    content.addEventListener('touchmove', (e) => handleTouchMove(e), { passive: false, signal });
    content.addEventListener('touchend', () => handleTouchEnd(), { signal });
    content.addEventListener('touchcancel', () => handleTouchCancel(), { signal });
    return () => controller.abort();
  }, []);

  return {
    pullProgress: phase === 'pulling' ? 1 : 0,
    isRefreshing: phase === 'refreshing',
    bind: { ref: contentRef },
    indicatorRef,
  };
}
