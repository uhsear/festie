import { scrubSensitiveUrl } from '@festie/shared/utils';
import type { router as appRouter } from '../router';

// Sentry loads on demand so its chunk stays off first paint. Start the load at boot with startSentry,
// and report a caught error with reportException. Neither waits for the other: an error that arrives
// before the chunk does is held, then sent once Sentry has initialised.

type SentryModule = typeof import('./sentryEntry');

const loadSentry = () => import('./sentryEntry');

let ready: Promise<SentryModule> | null = null;
const heldWindowErrors: unknown[] = [];

const holdError = (event: ErrorEvent) => heldWindowErrors.push(event.error ?? event.message);
const holdRejection = (event: PromiseRejectionEvent) => heldWindowErrors.push(event.reason);

function stopHolding() {
  window.removeEventListener('error', holdError);
  window.removeEventListener('unhandledrejection', holdRejection);
}

// Mirrors the backend lib/sentry.ts pattern: optional, no-op when the DSN is unset.
// Uses VITE_SENTRY_DSN (Vite exposes VITE_-prefixed env vars to the client bundle). The caller checks the DSN
// at its own call site, so a build without a DSN drops this whole module and the Sentry chunk with it.
export function startSentry(router: typeof appRouter): void {
  if (ready) return;
  // Sentry's own handlers install at init. Hold uncaught errors until then so an early crash is not lost.
  window.addEventListener('error', holdError);
  window.addEventListener('unhandledrejection', holdRejection);
  ready = loadSentry().then((Sentry) => {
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
    stopHolding();
    for (const error of heldWindowErrors.splice(0)) Sentry.captureException(error);
    return Sentry;
  });
  ready.catch((error: unknown) => {
    stopHolding();
    console.warn('Sentry failed to load:', error);
  });
}

/** Report a caught error. Waits for startSentry's load. Without a DSN there is no client, so it does nothing and Sentry is never fetched. */
export function reportException(error: unknown, hint?: Parameters<SentryModule['captureException']>[1]): void {
  if (!import.meta.env.VITE_SENTRY_DSN) return;
  (ready ?? loadSentry()).then(
    (Sentry) => Sentry.captureException(error, hint),
    (loadError: unknown) => console.warn('Sentry failed to load, error not reported:', loadError),
  );
}
