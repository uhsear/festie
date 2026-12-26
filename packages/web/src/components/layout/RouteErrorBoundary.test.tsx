import type React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as Sentry from '@sentry/react';
import RouteErrorBoundary, { RenderErrorBoundary } from './RouteErrorBoundary';

// --- Mocks ---

vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}));

// ---------------------------------------------------------------------------
// Helpers to construct typed errors matching ApiClientError's shape
// ---------------------------------------------------------------------------

function makeApiError(
  message: string,
  status: number,
  opts: { code?: string; isNetworkError?: boolean } = {},
): Error & { status: number; code?: string; isNetworkError?: boolean } {
  const err = new Error(message) as Error & {
    status: number;
    code?: string;
    isNetworkError?: boolean;
  };
  err.status = status;
  if (opts.code) err.code = opts.code;
  if (opts.isNetworkError !== undefined) err.isNetworkError = opts.isNetworkError;
  return err;
}

// ---------------------------------------------------------------------------
// RouteErrorBoundary — functional error component
// ---------------------------------------------------------------------------

describe('RouteErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockNavigate.mockClear();
  });

  it('Reload reloads the page when a route chunk failed to load', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const reset = vi.fn();
    const error = new TypeError('Failed to fetch dynamically imported module: /assets/map-abc.js');
    render(<RouteErrorBoundary error={error} reset={reset} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('says a new version is available, not offline, when a route chunk failed to load', () => {
    const error = new TypeError('Failed to fetch dynamically imported module: /assets/map-abc.js');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText('Festie was updated')).toBeInTheDocument();
    expect(screen.queryByText("You're offline")).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('says offline, not updated, when a route chunk fails to load while the device is offline', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const error = new TypeError('Failed to fetch dynamically imported module: /assets/map-abc.js');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText("You're offline")).toBeInTheDocument();
    expect(screen.queryByText('Festie was updated')).not.toBeInTheDocument();
    onLine.mockRestore();
  });

  it('Try again after a chunk failed offline: keeps the page while offline, and loads the page once the signal is back', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const reset = vi.fn();
    const user = userEvent.setup();
    render(<RouteErrorBoundary error={new Error('Offline: Failed to fetch dynamically imported module: /assets/map-abc.js')} reset={reset} />);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    onLine.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    onLine.mockRestore();
    vi.unstubAllGlobals();
  });

  it('shows rate-limit copy with minutes for a 429 with a long Retry-After', () => {
    const error = Object.assign(makeApiError('Too many requests', 429), { name: 'ApiClientError', retryAfter: '900' });
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText('Too many requests')).toBeInTheDocument();
    expect(screen.getByText(/Wait about 15 minutes/)).toBeInTheDocument();
    expect(screen.queryByText('Something broke')).not.toBeInTheDocument();
  });

  // ── Generic / unknown errors ─────────────────────────────────────────

  it('renders generic error heading for unknown errors', () => {
    const error = new Error('Crash');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText('Something broke')).toBeInTheDocument();
  });

  it('renders the generic heading when the router passes a non-Error value', () => {
    render(<RouteErrorBoundary error={'boom'} reset={vi.fn()} />);
    expect(screen.getByText('Something broke')).toBeInTheDocument();
  });

  it('renders the generic heading when the router passes null', () => {
    render(<RouteErrorBoundary error={null} reset={vi.fn()} />);
    expect(screen.getByText('Something broke')).toBeInTheDocument();
  });

  it('has role=alert for accessibility', () => {
    const error = new Error('Crash');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('renders one heading, one sentence and one Retry button for generic errors, and no mark or picture', () => {
    const error = new Error('Crash');
    const { container } = render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(container.querySelector('[data-testid="brand-mark"], svg, img')).toBeNull();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('makes the route error the page h1, since it replaces the page body', () => {
    render(<RouteErrorBoundary error={new Error('Crash')} reset={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Something broke');
  });

  it('calls reset when Retry is clicked', async () => {
    const user = userEvent.setup();
    const resetFn = vi.fn();
    const error = new Error('Crash');
    render(<RouteErrorBoundary error={error} reset={resetFn} />);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(resetFn).toHaveBeenCalledOnce();
  });

  it('logs the error to console on mount', () => {
    const error = new Error('Kaboom');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(console.error).toHaveBeenCalledWith('[route error]', error);
  });

  it('says offline for a network failure while the device is offline', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<RouteErrorBoundary error={makeApiError('Network request failed', 0, { isNetworkError: true })} reset={vi.fn()} />);
    expect(screen.getByText("You're offline")).toBeInTheDocument();
    onLine.mockRestore();
  });

  it('describes the Retry button in the generic description', () => {
    render(<RouteErrorBoundary error={new Error('Crash')} reset={vi.fn()} />);
    expect(screen.getByText('Try again. If it keeps happening, reload the page.')).toBeInTheDocument();
  });

  // ── Network errors ───────────────────────────────────────────────────

  it('shows offline message for ApiClientError with isNetworkError', () => {
    const error = makeApiError('Network request failed', 0, { isNetworkError: true });
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText("Can't reach Festie")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    // No "Back to the schedule" button for network errors
    expect(screen.queryByRole('button', { name: /back to the schedule/i })).not.toBeInTheDocument();
  });

  it('shows offline message for TypeError with "Failed to fetch"', () => {
    const error = new TypeError('Failed to fetch');
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText("Can't reach Festie")).toBeInTheDocument();
  });

  it('shows offline message for ApiClientError with status 0', () => {
    const error = makeApiError('Network request failed', 0);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText("Can't reach Festie")).toBeInTheDocument();
  });

  // ── 404 errors ───────────────────────────────────────────────────────

  it('shows "Page not found" for 404 errors', () => {
    const error = makeApiError('Not Found', 404);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText('Page not found')).toBeInTheDocument();
  });

  it('shows Back to the schedule button and hides Retry for 404', () => {
    const error = makeApiError('Not Found', 404);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByRole('button', { name: /back to the schedule/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  it('navigates to / when Back to the schedule is clicked on 404', async () => {
    const user = userEvent.setup();
    const error = makeApiError('Not Found', 404);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /back to the schedule/i }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/' });
  });

  // ── Server (5xx) errors ──────────────────────────────────────────────

  it('shows server error for 500 status', () => {
    const error = makeApiError('Internal Server Error', 500);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText('Server error')).toBeInTheDocument();
    expect(screen.getByText(/our server hit an error/i)).toBeInTheDocument();
  });

  it('shows error reference code when available', () => {
    const error = makeApiError('Internal Server Error', 502, { code: 'ERR_GW_TIMEOUT' });
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByText(/ERR_GW_TIMEOUT/)).toBeInTheDocument();
  });

  it('shows retry button for server errors', () => {
    const error = makeApiError('Internal Server Error', 503);
    render(<RouteErrorBoundary error={error} reset={vi.fn()} />);
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// RenderErrorBoundary — class-based boundary
// ---------------------------------------------------------------------------

describe('RenderErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('VITE_SENTRY_DSN', 'https://fake@sentry.io/1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function ThrowingChild(): React.ReactNode {
    throw new Error('Render crash');
  }

  it('renders children when no error', () => {
    render(
      <RenderErrorBoundary name="test">
        <div>Normal content</div>
      </RenderErrorBoundary>,
    );
    expect(screen.getByText('Normal content')).toBeInTheDocument();
  });

  it('catches render errors and shows error UI', () => {
    render(
      <RenderErrorBoundary name="timeline">
        <ThrowingChild />
      </RenderErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Something broke')).toBeInTheDocument();
  });

  it('labels the alert with the user-facing heading, not the internal name', () => {
    render(
      <RenderErrorBoundary name="timeline">
        <ThrowingChild />
      </RenderErrorBoundary>,
    );
    expect(screen.getByRole('alert', { name: 'Something broke' })).toBeInTheDocument();
  });

  it('reports the render crash to Sentry', async () => {
    render(
      <RenderErrorBoundary name="timeline">
        <ThrowingChild />
      </RenderErrorBoundary>,
    );
    // Sentry loads in its own chunk, so the report lands after the dynamic import resolves.
    await vi.waitFor(() =>
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.objectContaining({ message: 'Render crash' }), expect.anything()),
    );
  });

  it('Try again loads the page anew when a lazy part failed offline and the signal is back', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    function LazyPart(): React.ReactNode {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/AdminUsers-abc.js');
    }
    render(
      <RenderErrorBoundary name="admin">
        <LazyPart />
      </RenderErrorBoundary>,
    );
    onLine.mockReturnValue(true);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
    onLine.mockRestore();
    vi.unstubAllGlobals();
  });

  it('recovers when Try again is clicked', async () => {
    let shouldThrow = true;
    function MaybeThrow() {
      if (shouldThrow) throw new Error('Boom');
      return <div>Recovered</div>;
    }

    const user = userEvent.setup();
    render(
      <RenderErrorBoundary name="test">
        <MaybeThrow />
      </RenderErrorBoundary>,
    );
    expect(screen.getByText('Something broke')).toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Recovered')).toBeInTheDocument();
  });
});
