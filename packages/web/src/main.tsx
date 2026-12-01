// Must stay first: it sets zod jitless before any schema is built (see the module header).
import '@festie/shared/zodJitless';
import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { RouterProvider } from '@tanstack/react-router';
import { buildPersistOptions } from './lib/queryPersist';
import { LazyMotion } from 'motion/react';
import { router } from './router';
import { initWebVitals } from './lib/web-vitals';
import { ToastProvider } from './lib/toastContext';
import Toast from './components/layout/Toast';
import GlobalErrorBoundary from './components/layout/GlobalErrorBoundary';
import { scrubSensitiveUrl } from '@festie/shared/utils';
import './styles/globals.css';

// ── Sentry initialization ───────────────────────────────────────────────
// Mirrors the backend lib/sentry.js pattern: optional, no-op when DSN is
// unset. Uses VITE_SENTRY_DSN (Vite exposes VITE_-prefixed env vars to
// the client bundle).
if (import.meta.env.VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.MODE,
    release: import.meta.env.VITE_APP_VERSION || 'dev',
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_RATE ?? 0.05),
    // @sentry/react 11 replaced sendDefaultPii with dataCollection, and an unset
    // dataCollection now collects cookies, request/response bodies and query data.
    // This is the v10 sendDefaultPii:false baseline, matching the backend lib/sentry.ts.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ['forwarded', 'referer', '-ip', 'remote-', 'via', '-user'] },
        response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ['forwarded', 'token', '-ip', 'remote-', 'via', '-user'] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
    },
    integrations: [Sentry.tanstackRouterBrowserTracingIntegration(router)],
    // The password-reset token travels in the URL: keep it out of Sentry.
    beforeSend(event) {
      if (event.request) event.request.url = scrubSensitiveUrl(event.request.url);
      return event;
    },
    beforeSendTransaction(event) {
      if (event.request) event.request.url = scrubSensitiveUrl(event.request.url);
      return event;
    },
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.category === 'navigation' && breadcrumb.data) {
        breadcrumb.data.from = scrubSensitiveUrl(breadcrumb.data.from);
        breadcrumb.data.to = scrubSensitiveUrl(breadcrumb.data.to);
      }
      if ((breadcrumb.category === 'fetch' || breadcrumb.category === 'xhr') && breadcrumb.data) {
        breadcrumb.data.url = scrubSensitiveUrl(breadcrumb.data.url);
      }
      return breadcrumb;
    },
  });
}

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

import { useAuthStore, isTransientAuthError } from '@festie/shared';
import { setOnUnauthorized, noticeSignedOut, clearPersistedFailed } from '@festie/shared/services';
import { useUIStore } from '@festie/shared/stores/uiStore';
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
useAuthStore.subscribe((state) => {
  const newId = state.user?.id;
  const owner = readOfflineOwner();
  const userChanged = !!prevUserId && newId !== prevUserId;
  const otherOwner = !!newId && !!owner && owner !== newId;
  if (userChanged || otherOwner) {
    if (userChanged) queryClient.clear();
    clearOfflineQueue().catch(() => {});
    // A session that ends (newId undefined) keeps its failed list: the same owner can retry after
    // signing back in, and a different owner is caught by otherOwner at that sign-in.
    if (newId) {
      clearPersistedFailed().catch(() => {});
      useUIStore.getState().clearFailedSync();
    }
  }
  if (newId && newId !== owner) {
    try {
      localStorage.setItem(OWNER_KEY, newId);
    } catch {
      /* storage unavailable: the in-session check above still applies */
    }
  }
  prevUserId = newId;
});

const root = ReactDOM.createRoot(document.getElementById('root')!);

root.render(
  <React.StrictMode>
    <GlobalErrorBoundary>
      <LazyMotion features={() => import('motion/react').then((m) => m.domAnimation)} strict>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={buildPersistOptions()}
          // The snapshot is for offline reads. It can predate the last write (the persister
          // throttles) and still look fresh, so refetch it once restored; offline the refetch waits.
          onSuccess={() => void queryClient.invalidateQueries()}
        >
          <ToastProvider>
            <RouterProvider router={router} />
            <Toast />
          </ToastProvider>
        </PersistQueryClientProvider>
      </LazyMotion>
    </GlobalErrorBoundary>
  </React.StrictMode>,
);

// Real User Monitoring — only in production to avoid dev-noise.
// Backend: POST /api/v1/metrics/web-vitals (routes/client-metrics.js) records
// into prom histogram fp_web_vitals_seconds{metric,nav}. Offline-queued in
// localStorage (cap 50) and flushed on `online` + visibilitychange-hidden.
if (import.meta.env.PROD) {
  initWebVitals();
}

