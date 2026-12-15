import { describe, expect, it, vi } from 'vitest';
import { router } from './router';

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

describe('route-change focus', () => {
  it('moves focus to the page h1 inside main, not main itself', async () => {
    document.body.innerHTML = '<main id="main-content"><h1>Sign in</h1></main>';
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (cb(0), 0));
    await router.navigate({ to: '/login' });
    await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('h1')));
    vi.unstubAllGlobals();
  });
});
