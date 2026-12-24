import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { RouterProvider } from '@tanstack/react-router';
import { buildPersistOptions, manageSavedCrewData } from './lib/queryPersist';
import { LazyMotion } from 'motion/react';
import { router } from './router';
import { startSentry } from './lib/sentry';
import { ToastProvider } from './lib/toastContext';
import ToastHost, { prefetchToast } from './components/layout/ToastHost';
import GlobalErrorBoundary from './components/layout/GlobalErrorBoundary';
import './styles/globals.css';

// Sentry loads in its own chunk, so first paint does not carry it (see lib/sentry.ts).
if (import.meta.env.VITE_SENTRY_DSN) startSentry(router);

// Dev-only: expose zustand stores on window so smoke-test scripts and the
// /festival-mode manual-test harness can drive state without a backend.
// Tree-shaken in prod by the import.meta.env.DEV guard.
if (import.meta.env.DEV) {
  import('@festie/shared/stores').then((m) => {
    (window as unknown as Record<string, unknown>).__fs = m.useFestivalStore;
  });
  import('@festie/shared/stores/festivalModeStore').then((m) => {
    (window as unknown as Record<string, unknown>).__fms = m.useFestivalModeStore;
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 10, // 10 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
    // The api client owns offline writes: it queues replay-safe ones and fails the rest.
    // React Query's default 'online' mode would pause the mutation offline before it ever
    // reaches the client, leaving the button spinning with nothing queued.
    mutations: { networkMode: 'always' },
  },
});
manageSavedCrewData(queryClient);

import { useAuthStore, isTransientAuthError } from '@festie/shared';
import { setOnUnauthorized, noticeSignedOut, clearPersistedFailed } from '@festie/shared/services';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { clearOfflineQueue } from './hooks/useOfflineQueue';

setOnUnauthorized(async () => {
  // Read before refreshToken(), which clears the user on failure.
  const wasSignedIn = !!useAuthStore.getState().user;
  try {
    await useAuthStore.getState().refreshToken();
    return true;
  } catch (err) {
    // A network error, 429 or 5xx is not a sign-out: keep the user and the offline queue. Rethrow
    // it so the caller sees a transient error (a drain holds the entry) instead of the original 401.
    if (isTransientAuthError(err)) throw err;
    useAuthStore.getState().setUser(null);
    noticeSignedOut(wasSignedIn);
    return false;
  }
});

// Offline writes (queue and failed list) are persisted with no owner. Record who they belong to,
// so a session that ended without a sign-out (expired cookie, closed tab) cannot hand them to the
// next account that signs in on a fresh page load.
const OWNER_KEY = 'festie-offline-owner';
function readOfflineOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

let prevUserId: string | undefined;
/** The last account in this page load. It outlives the session, for when localStorage cannot say who the owner is. */
let lastUserId: string | undefined;
useAuthStore.subscribe((state) => {
  const newId = state.user?.id;
  const savedOwner = readOfflineOwner();
  const owner = savedOwner ?? lastUserId;
  const userChanged = !!prevUserId && newId !== prevUserId;
  const otherOwner = !!owner && newId !== owner;
  if (userChanged) queryClient.clear();
  // A session that ends (newId undefined) keeps its queue and failed list: the same owner can send and retry them
  // after signing back in, and a different owner is caught by otherOwner at that sign-in. A sign-out drops both in
  // resetAllStores.
  if (newId && (userChanged || otherOwner)) {
    clearOfflineQueue().catch(() => {});
    clearPersistedFailed().catch(() => {});
    useUIStore.getState().clearFailedSync();
  }
  if (newId && newId !== savedOwner) {
    try {
      localStorage.setItem(OWNER_KEY, newId);
    } catch {
      /* storage unavailable: lastUserId still tells the accounts of this page load apart */
    }
  }
  prevUserId = newId;
  lastUserId = newId ?? lastUserId;
});

// All tabs share one session cookie. After another tab changes the account, this tab would still show the
// old one while its writes are saved as the new one. Storage events never fire in the tab that wrote.
window.addEventListener('storage', (event) => {
  const tabUserId = useAuthStore.getState().user?.id;
  if (event.key !== 'festie-auth' || !tabUserId) return;
  try {
    const savedUserId = event.newValue === null ? undefined : JSON.parse(event.newValue).state.user?.id;
    if (savedUserId !== tabUserId) window.location.reload();
  } catch (error) {
    console.warn('Could not read the account another tab saved:', error);
  }
});

// A guest's picks and marks live only on the device, and each tab saves its whole maps. Take the maps another
// tab saved, so this tab's next save does not erase them. Replace, never union: an unpick must stay removed.
// A signed-in tab takes them too: it keeps them apart from the account's picks until its next successful
// session check merges them (mergeGuestPicks).
window.addEventListener('storage', (event) => {
  if (event.key !== 'festie-festival') return;
  try {
    // Read storage, not event.newValue: a queued event can be older than what is stored, and writing
    // that back makes two tabs swap maps without end.
    const saved = localStorage.getItem(event.key);
    if (saved === null) return;
    const { guestPicks = {}, guestInterests = {} } = JSON.parse(saved).state;
    const tab = useFestivalDataStore.getState();
    // setState saves this tab's whole state, which the other tab hears. Equal maps must end the exchange.
    if (JSON.stringify([guestPicks, guestInterests]) === JSON.stringify([tab.guestPicks, tab.guestInterests])) return;
    const guestMapsFromOtherTab = !!useAuthStore.getState().user;
    useFestivalDataStore.setState({ guestPicks, guestInterests, guestMapsFromOtherTab });
  } catch (error) {
    console.warn('Could not read the guest picks another tab saved:', error);
  }
});

const root = ReactDOM.createRoot(document.getElementById('root')!);

root.render(
  <React.StrictMode>
    <GlobalErrorBoundary>
      <LazyMotion features={() => import('./lib/motionFeatures').then((m) => m.default)} strict>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={buildPersistOptions()}
          // The snapshot is for offline reads. It can predate the last write (the persister
          // throttles) and still look fresh, so refetch it once restored; offline the refetch waits.
          onSuccess={() => void queryClient.invalidateQueries()}
        >
          <ToastProvider>
            <RouterProvider router={router} />
            <ToastHost />
          </ToastProvider>
        </PersistQueryClientProvider>
      </LazyMotion>
    </GlobalErrorBoundary>
  </React.StrictMode>,
);
prefetchToast();

// Real User Monitoring — only in production to avoid dev-noise.
// Backend: POST /api/v1/metrics/web-vitals (routes/client-metrics.js) records
// into prom histogram fp_web_vitals_seconds{metric,nav}. Offline-queued in
// localStorage (cap 50) and flushed on `online` + visibilitychange-hidden.
// The web-vitals chunk loads at boot, off first paint; its observers replay entries recorded before they attach.
if (import.meta.env.PROD) {
  import('./lib/web-vitals')
    .then((m) => m.initWebVitals())
    .catch((error: unknown) => console.warn('web-vitals failed to load:', error));
}
