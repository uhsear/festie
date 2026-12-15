import { useEffect } from 'react';
import { useRouter } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useInboxStore } from '@festie/shared/stores/inboxStore';
import { useUIStore } from '@festie/shared/stores/uiStore';

/** Loads the inbox on mount, when the tab becomes visible again and when the service worker reports a push. */
export function useInboxRefresh(): void {
  const signedIn = useAuthStore((s) => !!s.user);
  const router = useRouter();

  useEffect(() => {
    if (!signedIn) return;
    const refresh = () => {
      if (useUIStore.getState().offlineMode) return;
      void useInboxStore.getState().load();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    // push-sw.js posts 'push' for a new notification and 'navigate' for a notification click.
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'push') refresh();
      else if (e.data?.type === 'navigate' && typeof e.data.href === 'string') {
        const url = new URL(e.data.href, window.location.origin);
        if (url.origin === window.location.origin) router.history.push(url.pathname + url.search + url.hash);
        e.ports[0]?.postMessage('ok');
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, [signedIn, router]);
}
