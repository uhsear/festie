import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '../ui/Button';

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

    const hadController = !!navigator.serviceWorker.controller;

    const handleControllerChange = () => {
      if (!hadController) return;
      updateReadyRef.current = true;
      setUpdateReady(true);
    };

    // After a deploy, old lazy route chunks are gone. The user is leaving that
    // screen anyway, so reload instead of showing a broken route.
    const handlePreloadError = (event: Event) => {
      if (!updateReadyRef.current) return;
      event.preventDefault();
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    window.addEventListener('vite:preloadError', handlePreloadError);

    // Periodic update check so long-lived tabs pick up new SWs. A hidden tab skips the poll and checks
    // once when it becomes visible, so background tabs do not request the worker every minute.
    const checkForUpdates = async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.update();
      } catch (err) {
        console.error('SW update check failed:', err);
      }
    };
    const checkWhenVisible = () => {
      if (document.visibilityState === 'visible') void checkForUpdates();
    };
    checkWhenVisible();
    const interval = setInterval(checkWhenVisible, 60000);
    document.addEventListener('visibilitychange', checkWhenVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkWhenVisible);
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
    <div role="status">
      {showing && (
        <div
          ref={barRef}
          className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md bottom-[calc(var(--bottom-nav-h,0px)+var(--sticky-bar-h,0px)+var(--sos-dock-h,0px)+12px+env(safe-area-inset-bottom,0px))] z-[var(--z-toast)] flex items-center justify-between gap-3 rounded-lg border border-border bg-bg-elevated px-4 py-2 text-sm text-text-primary shadow-lg"
        >
          <span>A new version of Festie is ready.</span>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
              Later
            </Button>
            <Button size="sm" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
