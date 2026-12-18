import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  tanstackRouterBrowserTracingIntegration: vi.fn(() => ({ name: 'tracing' })),
}));

const router = {} as never;

// A fresh module and a closed gate per test. The gate holds the Sentry chunk back the way a slow network would.
async function load() {
  vi.resetModules();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  vi.doMock('@sentry/react', async () => {
    requested = true;
    await gate;
    return sentry;
  });
  return { ...(await import('./sentry')), release, wasRequested: () => requested };
}

describe('lib/sentry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('@sentry/react');
  });

  it('does not load Sentry to report an error when no DSN is set', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', '');
    const { reportException, wasRequested } = await load();
    reportException(new Error('no client'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(wasRequested()).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('holds an error reported before the chunk arrives and sends it after init', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://fake@sentry.io/1');
    const { startSentry, reportException, release } = await load();
    startSentry(router);
    const error = new Error('first crash');
    reportException(error, { tags: { boundary: 'root' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sentry.captureException).not.toHaveBeenCalled();

    release();

    await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalledWith(error, { tags: { boundary: 'root' } }));
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.init.mock.invocationCallOrder[0]).toBeLessThan(sentry.captureException.mock.invocationCallOrder[0]!);
  });

  it('replays an uncaught window error that fired before init, once', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://fake@sentry.io/1');
    const { startSentry, release } = await load();
    startSentry(router);
    const error = new Error('uncaught at boot');
    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }));
    const remove = vi.spyOn(window, 'removeEventListener');
    release();

    await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalledWith(error));
    // Held listeners are gone after init: Sentry's own handlers take over, so a later error is not sent twice.
    expect(remove).toHaveBeenCalledWith('error', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
