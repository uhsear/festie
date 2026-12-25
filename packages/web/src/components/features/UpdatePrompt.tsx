import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { startVisibleInterval } from '../../hooks/useVisibleInterval';
import Button from '../ui/Button';
import Notice, { NOTICE_FLOAT } from '../ui/Notice';
import { cn } from '../../lib/utils';
import { isLeavingDuringWatchedWork, pageStayed } from '../../lib/pageLeaving';

/**
 * With vite-plugin-pwa configured as `registerType: 'autoUpdate'`, the
 * service worker uses skipWaiting + clientsClaim to activate immediately.
 * A `controllerchange` after the page already had a controller means a new
 * build is live. We show a bar instead of reloading, so a deploy never wipes
 * what the user is typing. The first install also fires `controllerchange`
 * (clientsClaim); that case is ignored.
 */
export default function UpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const updateReadyRef = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let hadController = !!navigator.serviceWorker.controller;

    const handleControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      updateReadyRef.current = true;
      setUpdateReady(true);
    };

    // After a deploy, old lazy route chunks are gone. The user is leaving that
    // screen anyway, so reload instead of showing a broken route. Firefox also fails
    // a preload that a starting navigation cancels. If that navigation started while
    // a route chunk was loading (the router watches those loads), the reload waits
    // until the page shows it stayed, so it never aborts that navigation.
    const handlePreloadError = (event: Event) => {
      if (!updateReadyRef.current) return;
      event.preventDefault();
      if (isLeavingDuringWatchedWork()) void pageStayed().then(() => window.location.reload());
      else window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    window.addEventListener('vite:preloadError', handlePreloadError);

    // Periodic update check so long-lived tabs pick up new SWs. A hidden tab runs no timer and checks
    // once when it becomes visible, so background tabs neither request the worker nor wake every minute.
    const checkForUpdates = async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.update();
      } catch (err) {
        console.error('SW update check failed:', err);
      }
    };
    if (document.visibilityState === 'visible') void checkForUpdates();
    const stopInterval = startVisibleInterval(() => void checkForUpdates(), 60000);

    return () => {
      stopInterval();
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      window.removeEventListener('vite:preloadError', handlePreloadError);
    };
  }, []);

  const showing = updateReady && !dismissed;

  // The toast stack reads --update-bar-h and sits above the bar, so a toast never hides Reload and Later.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const root = document.documentElement;
    if (!showing || !bar) return;
    const sync = () => root.style.setProperty('--update-bar-h', `${bar.offsetHeight + 8}px`);
    sync();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      root.style.removeProperty('--update-bar-h');
    };
  }, [showing]);

  // The status region stays mounted and fills later, so screen readers announce the prompt.
  return (
    // data-update: it takes one of the shell's two places, although it floats above the tab bar.
    <div role="status" data-update={showing || undefined}>
      {showing && (
        <Notice
          ref={barRef}
          sign={RefreshCw}
          title="A new version of Festie is ready."
          action={
            <>
              <Button variant="utility" onClick={() => window.location.reload()}>
                Reload
              </Button>
              <Button variant="ghost" onClick={() => setDismissed(true)}>
                Later
              </Button>
            </>
          }
          className={cn(
            NOTICE_FLOAT,
            'fixed left-[max(0.75rem,env(safe-area-inset-left))] right-[calc(0.75rem+var(--nav-rail-w,0px))] sm:right-auto sm:left-[calc(50%-var(--nav-rail-w,0px)/2)] sm:-translate-x-1/2 sm:w-full sm:max-w-md bottom-[calc(var(--bottom-nav-h,0px)+var(--sticky-bar-h,0px)+12px+env(safe-area-inset-bottom,0px))] z-[var(--z-toast)]',
          )}
        />
      )}
    </div>
  );
}
