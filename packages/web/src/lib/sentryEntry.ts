// The only Sentry exports the app uses. lib/sentry.ts imports this module dynamically. Naming the exports here lets
// the bundler tree-shake @sentry/react to them; a dynamic import of the package itself keeps every export.
export { init, captureException, tanstackRouterBrowserTracingIntegration } from '@sentry/react';
