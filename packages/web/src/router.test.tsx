import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen } from '@testing-library/react';
import { useAuthStore } from '@festie/shared';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FestivalSet } from '@festie/shared/types';
import type { ArtistSheetTarget } from '@festie/shared/utils/artistSheet';
import { Suspense } from 'react';
import { usePageBackCloses } from './hooks/usePageBackCloses';
import { leavePage } from './hooks/useScrollReset';
import { watchLeaving } from './lib/pageLeaving';
import { ToastProvider } from './lib/toastContext';
import { holdChunkErrorWhileLeaving, lazyRouteComponent, prefetchMainRoutes, router } from './router';

// Every watch the router opens gets a spied stop(), so a test can check the watch closes when its load settles.
vi.mock('./lib/pageLeaving', async (importOriginal) => {
  const real = await importOriginal<typeof import('./lib/pageLeaving')>();
  return {
    ...real,
    watchLeaving: vi.fn(() => {
      const watch = real.watchLeaving();
      return { ...watch, stop: vi.fn(watch.stop) };
    }),
  };
});

vi.mock('./hooks/useScrollReset', () => ({ leavePage: vi.fn() }));

// The register chunk stays "downloading" until a test opens the gate.
const gate = vi.hoisted(() => {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
});
vi.mock('./routes/register', async () => {
  await gate.opened;
  return { default: () => <div data-testid="register-page">Register</div> };
});

// Counts what prefetchMainRoutes pulls in for the map without loading maplibre-gl into jsdom.
const mapWarm = vi.hoisted(() => ({ routeLoaded: vi.fn(), partLoaded: vi.fn(), warmMapLibre: vi.fn(() => Promise.resolve()) }));
vi.mock('./routes/map', () => {
  mapWarm.routeLoaded();
  return { default: () => null };
});
vi.mock('./components/crew/crew-map/mapLibrary', () => ({ warmMapLibre: mapWarm.warmMapLibre }));
vi.mock('./components/crew/crew-map/FestivalMap', () => {
  mapWarm.partLoaded('map');
  return { default: () => null };
});
vi.mock('./components/crew/crew-map/MapDock', () => {
  mapWarm.partLoaded('dock');
  return { default: () => null };
});

// Records the address each time the shell renders, where the real one reads its ?festival= link.
const shellAt = vi.hoisted(() => vi.fn());
vi.mock('./components/layout/AppShell', () => ({
  default: () => {
    shellAt(window.location.pathname + window.location.search);
    return null;
  },
}));

const validateCrewSearch = (search: Record<string, unknown>) => {
  const validate = router.routesByPath['/crew'].options.validateSearch as (s: Record<string, unknown>) => unknown;
  return validate(search);
};

describe('manage route', () => {
  it('is registered and keeps only valid festival params', () => {
    const route = router.routesByPath['/manage'];
    expect(route).toBeDefined();
    const validate = route.options.validateSearch as (s: Record<string, unknown>) => unknown;
    expect(validate({ festival: 'f-1', view: 'import', q: 'x' })).toEqual({ festival: 'f-1', view: 'import', q: 'x' });
    expect(validate({ festival: 'bad id!', view: 'junk' })).toEqual({});
  });
});

describe('crew route search', () => {
  it('maps old tab keys to the new ones', () => {
    expect(validateCrewSearch({ tab: 'expenses' })).toEqual({ tab: 'money' });
  });

  it('drops an unknown tab', () => {
    expect(validateCrewSearch({ tab: 'junk' })).toEqual({});
  });

  it('keeps the sos param', () => {
    expect(validateCrewSearch({ sos: 'u1', tab: 'meeting' })).toEqual({ sos: 'u1', tab: 'find' });
  });

  it('keeps a valid crew id and returns any other value as an explicit undefined', () => {
    expect(validateCrewSearch({ crew: 'c-1' })).toHaveProperty('crew', 'c-1');
    for (const crew of ['../users/me', '', 7, 'x'.repeat(101)]) {
      expect(validateCrewSearch({ crew })).toHaveProperty('crew', undefined);
    }
  });
});

describe('crew route meeting-point prefill search', () => {
  const valid = { mpLat: '28.5', mpLng: '-81.4', mpLocation: 'Main gate' };

  it('keeps a valid lat, lng and location, and defaults the label', () => {
    expect(validateCrewSearch(valid)).toMatchObject({
      mpLat: 28.5,
      mpLng: -81.4,
      mpLocation: 'Main gate',
      mpLabel: 'Meet at Main gate',
    });
  });

  it.each([
    ['lat out of range', { ...valid, mpLat: '91' }],
    ['lat not a number', { ...valid, mpLat: 'abc' }],
    ['lng out of range', { ...valid, mpLng: '-181' }],
    ['lng missing', { mpLat: '28.5', mpLocation: 'Main gate' }],
    ['location blank', { ...valid, mpLocation: '   ' }],
    ['location missing', { mpLat: '28.5', mpLng: '-81.4' }],
  ])('drops the whole prefill to undefined for %s', (_name, search) => {
    const out = validateCrewSearch(search) as Record<string, unknown>;
    for (const key of ['mpLat', 'mpLng', 'mpLabel', 'mpLocation', 'mpStage']) expect(out[key]).toBeUndefined();
  });

  it('trims and caps the location and label', () => {
    const out = validateCrewSearch({ ...valid, mpLocation: `  ${'x'.repeat(300)}  `, mpLabel: ` ${'y'.repeat(300)} ` }) as Record<
      string,
      string
    >;
    expect(out.mpLocation).toBe('x'.repeat(200));
    expect(out.mpLabel).toBe('y'.repeat(100));
  });
});

describe('login and register next param', () => {
  const validate = (path: '/login' | '/register', search: Record<string, unknown>) =>
    (router.routesByPath[path].options.validateSearch as (s: Record<string, unknown>) => { next?: string })(search);

  it.each(['/login', '/register'] as const)('%s keeps a same-site path', (path) => {
    expect(validate(path, { next: '/join/ABC' }).next).toBe('/join/ABC');
  });

  it.each(['/login', '/register'] as const)('%s returns next explicitly undefined for off-site values', (path) => {
    for (const next of ['https://evil.example', 'http://evil.example', '//evil.example', String.raw`/\evil.example`]) {
      const result = validate(path, { next });
      // The router spreads the raw search under the validated one, so the key must be present to override it.
      expect(result).toHaveProperty('next', undefined);
    }
  });
});

describe('index route redirect', () => {
  it('sends / to /cards and keeps the query string', async () => {
    const { createMemoryHistory } = await import('@tanstack/react-router');
    const memoryRouter = new (router.constructor as new (o: unknown) => typeof router)({
      ...router.options,
      history: createMemoryHistory({ initialEntries: ['/?festival=fk-2026&ref=share-picks'] }),
    });
    await memoryRouter.load();
    expect(memoryRouter.state.location.pathname).toBe('/cards');
    expect(memoryRouter.state.location.search).toMatchObject({ festival: 'fk-2026', ref: 'share-picks' });
  });
});

describe('browser push landing', () => {
  // useFestivalLoader reads ?festival= from the address bar once the shell renders, so the router must keep it there.
  it.each([
    ['/map', '/map'],
    ['/timeline', '/grid'],
    ['/picks', '/picks'],
    ['/festival-mode', '/festival-mode'],
  ])('%s?festival= still names the festival when the shell first renders', async (path, landed) => {
    const { createBrowserHistory, RouterProvider } = await import('@tanstack/react-router');
    window.history.replaceState({}, '', `${path}?festival=f2`);
    shellAt.mockClear();
    const landing = new (router.constructor as new (o: unknown) => typeof router)({ ...router.options, history: createBrowserHistory() });
    await act(async () => {
      render(<RouterProvider router={landing} />);
    });
    await vi.waitFor(() => expect(shellAt).toHaveBeenCalled());
    expect(shellAt.mock.calls[0]![0]).toBe(`${landed}?festival=f2`);
    // The router counts its steps in this state, and Back needs the count.
    window.history.replaceState({ __TSR_index: 0 }, '', '/');
  });
});

describe('/map search', () => {
  it('takes the stage of a link and the caller of the SOS banner, and nothing else', () => {
    const validate = router.routesByPath['/map'].options.validateSearch as (s: Record<string, unknown>) => unknown;
    expect(validate({ focusStage: 's1' })).toEqual({ focusStage: 's1' });
    expect(validate({ sos: 'u1' })).toEqual({ sos: 'u1' });
    expect(validate({ focusStage: '', sos: 'x'.repeat(101), other: 1 })).toEqual({});
    expect(validate({ focusStage: 7, sos: ['u1'] })).toEqual({});
  });
});

describe('route-change focus', () => {
  it('moves focus to the page h1 inside main, not main itself', async () => {
    document.body.innerHTML = '<main id="main-content"><h1>Sign in</h1></main>';
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (cb(0), 0));
    await router.navigate({ to: '/login' });
    await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('h1')));
    vi.unstubAllGlobals();
  });
});

describe('return to a page', () => {
  it('counts Back as a return and a link as a new visit', async () => {
    // What the mounted router does for each change of its history.
    const stop = router.history.subscribe(router.load);
    await router.navigate({ to: '/forgot-password' });
    await router.navigate({ to: '/reset-password' });
    expect(leavePage).toHaveBeenLastCalledWith('/forgot-password', expect.objectContaining({ pathname: '/reset-password' }), false);
    router.history.back();
    await vi.waitFor(() =>
      expect(leavePage).toHaveBeenLastCalledWith('/reset-password', expect.objectContaining({ pathname: '/forgot-password' }), true),
    );
    await router.navigate({ to: '/login' });
    expect(leavePage).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ pathname: '/login' }), false);
    stop();
  });

  it('counts a link as a new visit after a page refused a Back', async () => {
    const stop = router.history.subscribe(router.load);
    await router.navigate({ to: '/forgot-password' });
    await router.navigate({ to: '/reset-password' });
    const unblock = router.history.block({ blockerFn: () => true, enableBeforeUnload: false });
    const pops = vi.fn();
    window.addEventListener('popstate', pops);
    router.history.back();
    // The Back, and the step forward that takes it back.
    await vi.waitFor(() => expect(pops).toHaveBeenCalledTimes(2));
    window.removeEventListener('popstate', pops);
    expect(window.location.pathname).toBe('/reset-password');
    unblock();
    await router.navigate({ to: '/login' });
    expect(leavePage).toHaveBeenLastCalledWith('/reset-password', expect.objectContaining({ pathname: '/login' }), false);
    stop();
  });

  it('closes the open set panel on a Back that changes the page, and not on a redirect, which opens it for /set/:id', async () => {
    const stop = router.history.subscribe(router.load);
    const detailSet = { id: 's1' } as FestivalSet;
    await router.navigate({ to: '/forgot-password' });
    useUIStore.setState({ detailSet, detailAutoSpotify: true });
    await router.navigate({ to: '/reset-password', replace: true });
    await router.navigate({ to: '/login' });
    expect(useUIStore.getState().detailSet).toBe(detailSet);
    router.history.back();
    await vi.waitFor(() => expect(useUIStore.getState()).toMatchObject({ detailSet: null, detailAutoSpotify: false }));
    stop();
  });

  it('closes the artist sheet and the shell overlays on a Back that changes the page, and not on a link or a refused Back', async () => {
    const stop = router.history.subscribe(router.load);
    const closeOverlay = vi.fn();
    const overlay = renderHook(() => usePageBackCloses(closeOverlay));
    await router.navigate({ to: '/forgot-password' });
    useArtistSheetStore.getState().open({} as ArtistSheetTarget);
    await router.navigate({ to: '/reset-password' });
    const unblock = router.history.block({ blockerFn: () => true, enableBeforeUnload: false });
    const pops = vi.fn();
    window.addEventListener('popstate', pops);
    router.history.back();
    await vi.waitFor(() => expect(pops).toHaveBeenCalledTimes(2));
    window.removeEventListener('popstate', pops);
    unblock();
    expect(useArtistSheetStore.getState().isOpen).toBe(true);
    expect(closeOverlay).not.toHaveBeenCalled();
    router.history.back();
    await vi.waitFor(() => expect(useArtistSheetStore.getState().isOpen).toBe(false));
    expect(closeOverlay).toHaveBeenCalledTimes(1);
    overlay.unmount();
    useArtistSheetStore.setState({ target: null });
    stop();
  });
});

describe('prefetchMainRoutes', () => {
  const idle = vi.fn();
  let resources = 5;

  beforeEach(() => {
    vi.useFakeTimers();
    idle.mockReset();
    resources = 5;
    Object.defineProperty(window, 'requestIdleCallback', { value: idle, configurable: true });
    Object.defineProperty(window, 'cancelIdleCallback', { value: vi.fn(), configurable: true });
    vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => new Array(resources) as never);
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'requestIdleCallback');
    Reflect.deleteProperty(window, 'cancelIdleCallback');
  });

  it('waits for a quiet second, then for an idle callback, before fetching anything', () => {
    prefetchMainRoutes();
    expect(idle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(999);
    expect(idle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it('keeps waiting while new resources are still finishing', () => {
    prefetchMainRoutes();
    resources = 9;
    vi.advanceTimersByTime(1000);
    expect(idle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it('stops waiting after the cap even if the network never goes quiet', () => {
    prefetchMainRoutes();
    for (let i = 0; i < 12; i++) {
      resources += 1;
      vi.advanceTimersByTime(1000);
    }
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it('waits for the window load event first', () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    prefetchMainRoutes();
    vi.advanceTimersByTime(5000);
    expect(idle).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(1000);
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it('loads the map route and warms the map engine once idle, not before', async () => {
    idle.mockImplementation((cb: () => void) => cb());
    mapWarm.routeLoaded.mockClear();
    mapWarm.warmMapLibre.mockClear();
    prefetchMainRoutes();
    vi.advanceTimersByTime(999);
    expect(mapWarm.warmMapLibre).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(mapWarm.warmMapLibre).toHaveBeenCalledTimes(1));
    expect(mapWarm.routeLoaded).toHaveBeenCalled();
    await vi.waitFor(() => expect(mapWarm.partLoaded.mock.calls.flat().sort()).toEqual(['dock', 'map']));
  });

  it('does nothing once cancelled', () => {
    const cancel = prefetchMainRoutes();
    cancel();
    vi.advanceTimersByTime(20_000);
    expect(idle).not.toHaveBeenCalled();
  });
});

describe('sign-in page footer', () => {
  const RegisterPage = () => {
    const Page = router.routesByPath['/register'].options.component as () => React.JSX.Element;
    return <Page />;
  };

  afterEach(() => useAuthStore.setState({ user: null }));

  // Beside the fallback the footer sat at the bottom of the screen and jumped when the page replaced it (CLS 0.27).
  it('appears together with the page, never beside the loading fallback', async () => {
    await act(async () => {
      render(<RegisterPage />);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('contentinfo', { name: 'Legal and help' })).not.toBeInTheDocument();
    await act(async () => gate.open());
    expect(screen.getByTestId('register-page')).toBeInTheDocument();
    // As wide as the column of AuthLayout, so the links start below the FESTIE name on a wide window.
    expect(screen.getByRole('contentinfo', { name: 'Legal and help' })).toHaveClass('max-w-[420px]');
  });

  it.each(['/verify-email', '/login/discord', '/discord/signin', '/discord/link'] as const)('shows the legal links once on %s, which draws its own', async (path) => {
    const { RouterContextProvider } = await import('@tanstack/react-router');
    // Loaded first, so a slow machine does not use up the wait below.
    await Promise.all([import('./routes/verify-email'), import('./routes/login-discord'), import('./routes/discord-entry')]);
    const Page = router.routesByPath[path].options.component as () => React.JSX.Element;
    await router.navigate({ to: path });
    await act(async () => {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ToastProvider>
            <RouterContextProvider router={router}>
              <Page />
            </RouterContextProvider>
          </ToastProvider>
        </QueryClientProvider>,
      );
    });
    expect(await screen.findAllByRole('contentinfo', { name: 'Legal and help' })).toHaveLength(1);
  });

  it('is left out for a signed-in visitor', async () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'asir' } as never });
    gate.open();
    await act(async () => {
      render(<RegisterPage />);
    });
    expect(screen.getByTestId('register-page')).toBeInTheDocument();
    expect(screen.queryByRole('contentinfo', { name: 'Legal and help' })).not.toBeInTheDocument();
  });
});

describe('holdChunkErrorWhileLeaving', () => {
  // Route chunks that earlier tests started may still be loading. One that adds a <style> under fake timers makes
  // jsdom start its render timer, which the timer counts below would then include.
  beforeAll(() => vi.dynamicImportSettled(), 60_000);
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const chunkError = () => new TypeError('error loading dynamically imported module: /assets/cards.js');
  // A chunk request the test fails by hand, as Firefox does when a navigation starts.
  function pendingChunk() {
    let fail!: () => void;
    const importer = () => new Promise<never>((_, reject) => (fail = () => reject(chunkError())));
    return { importer, fail: () => fail() };
  }
  // Starts a load, starts a navigation (beforeunload), then fails the chunk the way Firefox cancels it.
  async function failWhileLeaving() {
    const chunk = pendingChunk();
    const settled = vi.fn();
    holdChunkErrorWhileLeaving(chunk.importer)().catch(settled);
    window.dispatchEvent(new Event('beforeunload'));
    chunk.fail();
    await vi.advanceTimersByTimeAsync(0);
    return settled;
  }
  const setVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('rejects at once when the page is not leaving', async () => {
    const chunk = pendingChunk();
    const settled = vi.fn();
    holdChunkErrorWhileLeaving(chunk.importer)().catch(settled);
    chunk.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(expect.any(TypeError));
  });

  // Firefox cancels the chunk request when a navigation starts; rejecting then made TanStack reload over that navigation.
  it('holds a chunk error while the page is leaving, past a slow navigation, until the 30 s fallback', async () => {
    const settled = await failWhileLeaving();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(expect.any(TypeError));
  });

  const tapAfterGrace = (type: string) => async () => {
    await vi.advanceTimersByTimeAsync(2_000);
    window.dispatchEvent(new Event(type));
  };
  it.each([
    ['a pointer press after the 2 s grace', tapAfterGrace('pointerdown')],
    ['a key press after the 2 s grace', tapAfterGrace('keydown')],
    ['pageshow', async () => void window.dispatchEvent(new Event('pageshow'))],
    [
      'the tab coming back after it was hidden',
      async () => {
        setVisibility('hidden');
        setVisibility('visible');
      },
    ],
  ])('releases a held chunk error on %s, a sign the page stayed, and cleans up', async (_, signal) => {
    const settled = await failWhileLeaving();
    const remove = vi.spyOn(window, 'removeEventListener');
    const removeDoc = vi.spyOn(document, 'removeEventListener');
    await signal();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(expect.any(TypeError));
    for (const type of ['pointerdown', 'keydown', 'pageshow']) {
      expect(remove).toHaveBeenCalledWith(type, expect.any(Function), ...(type === 'pageshow' ? [] : [true]));
    }
    expect(removeDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
    remove.mockRestore();
    removeDoc.mockRestore();
  });

  // A tap during a slow Firefox navigation is impatience; reloading on it would abort the navigation again.
  it.each(['pointerdown', 'keydown'])('ignores a %s inside the 2 s grace after the navigation started', async (type) => {
    const settled = await failWhileLeaving();
    await vi.advanceTimersByTimeAsync(1_999);
    window.dispatchEvent(new Event(type));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pageshow'));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalled();
  });

  it('cleans up its listeners and timer when the 30 s fallback releases the hold', async () => {
    const settled = await failWhileLeaving();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(settled).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    const remove = vi.spyOn(window, 'removeEventListener');
    window.dispatchEvent(new Event('pageshow'));
    expect(remove).not.toHaveBeenCalled();
    remove.mockRestore();
  });

  it('does not take a visible tab staying visible as a sign the page stayed', async () => {
    const settled = await failWhileLeaving();
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
  });

  it('does not hold a later load for a navigation that an earlier load saw', async () => {
    await failWhileLeaving();
    await vi.advanceTimersByTimeAsync(30_000);
    const second = pendingChunk();
    const settled = vi.fn();
    holdChunkErrorWhileLeaving(second.importer)().catch(settled);
    second.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(expect.any(TypeError));
  });

  it.each([
    ['a loaded chunk', () => Promise.resolve({ default: 1 })],
    ['a failed chunk', () => Promise.reject(chunkError())],
  ])('stops watching for a navigation once %s settles', async (_, importer) => {
    await holdChunkErrorWhileLeaving(importer)().catch(() => {});
    const watch = vi.mocked(watchLeaving).mock.results.at(-1)?.value as ReturnType<typeof watchLeaving>;
    expect(watch.stop).toHaveBeenCalledTimes(1);
  });
});

describe('wrapped lazyRouteComponent', () => {
  const originalLocation = window.location;
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    Object.defineProperty(window, 'location', { value: { ...originalLocation, reload }, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
    vi.useRealTimers();
  });

  it('still reloads at once on a missing chunk when the page is not leaving', async () => {
    const Route = lazyRouteComponent(() =>
      Promise.reject(new TypeError('error loading dynamically imported module: /assets/gone.js')),
    );
    // The load settles on microtasks alone: no timer advances, so a hold would leave it pending.
    await Route.preload?.();
    // React renders the route again after it suspends; with the reload mocked, that render throws the chunk error.
    expect(() =>
      render(
        <Suspense fallback={null}>
          <Route />
        </Suspense>,
      ),
    ).toThrow('dynamically imported module');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // Offline, a reload swaps Festie for the browser's own error page, which does not come back with the signal.
  it.each([
    ['Chromium', 'Failed to fetch dynamically imported module: /assets/gone.js'],
    ['Firefox', 'error loading dynamically imported module: /assets/gone.js'],
    ['Safari', 'Importing a module script failed.'],
  ])('shows the page its own error instead of a reload when %s cannot load a chunk offline', async (_, message) => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const Route = lazyRouteComponent(() => Promise.reject(new TypeError(message)));
    await Route.preload?.();
    expect(() =>
      render(
        <Suspense fallback={null}>
          <Route />
        </Suspense>,
      ),
    ).toThrow(message);
    expect(reload).not.toHaveBeenCalled();
    onLine.mockRestore();
  });

  // The library keeps a failed load, so a tab whose background load failed offline is drawn with that same error later.
  it('reloads once when a chunk failed offline in the background and its page is opened with the signal back', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const Route = lazyRouteComponent(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/picks.js')));
    await Route.preload?.();
    onLine.mockReturnValue(true);
    expect(() =>
      render(
        <Suspense fallback={null}>
          <Route />
        </Suspense>,
      ),
    ).toThrow(/^Failed to fetch dynamically imported module/);
    expect(reload).toHaveBeenCalledTimes(1);
    onLine.mockRestore();
  });
});
