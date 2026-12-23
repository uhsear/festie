import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// Shared mutable refs, hoisted so the vi.mock factories below can read them.
const h = vi.hoisted(() => ({
  checkSession: vi.fn(async () => {}),
  joinByCode: vi.fn(async () => {}),
  loadFestivals: vi.fn(async () => {}),
  loadCrews: vi.fn(async () => {}),
  apiGet: vi.fn(async (_path: string): Promise<unknown> => []),
  selectFestival: vi.fn(async (_id: string) => {}),
  festivals: [] as { id: string; name?: string }[],
  state: {
    user: null as unknown,
    sessionChecked: false,
    sessionVerified: false,
    // Whose profiles the store says its last select loaded; null while it says nothing.
    selectViewer: null as string | null,
    hydrated: true,
    cb: null as null | (() => void),
    currentFestival: null as unknown,
    currentProfile: null as unknown,
    // What the festival store has persisted; getState() reads it.
    cachedFestival: null as unknown,
    currentFestivalId: null as string | null,
    cachedFestivalId: null as string | null,
    isAdmin: false,
    guestPicks: {} as Record<string, unknown>,
    guestInterests: {} as Record<string, unknown>,
    isLoading: false,
  },
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

vi.mock('@festie/shared', () => {
  const authState = () => ({
    user: h.state.user,
    isAdmin: h.state.isAdmin,
    sessionChecked: h.state.sessionChecked, sessionVerified: h.state.sessionVerified, checkSession: h.checkSession,
  });
  // useAuthStore is both a selector-hook and carries getState()/persist statics.
  const useAuthStore = Object.assign((sel: (s: ReturnType<typeof authState>) => unknown) => sel(authState()), {
    getState: authState,
    persist: {
      hasHydrated: () => h.state.hydrated,
      onFinishHydration: (cb: () => void) => {
        h.state.cb = cb;
        return () => {};
      },
    },
  });
  return { useAuthStore };
});

vi.mock('@festie/shared/stores', () => {
  const slice = {
    loadFestivals: h.loadFestivals,
    selectFestival: h.selectFestival,
    get currentFestival() {
      return h.state.currentFestival;
    },
    get currentProfile() {
      return h.state.currentProfile;
    },
    loadProfiles: vi.fn(async () => {}),
  };
  const useFestivalStore = Object.assign((sel: (s: typeof slice) => unknown) => sel(slice), {
    getState: () => ({
      festivals: h.festivals as unknown[],
      currentFestival: h.state.cachedFestival,
      currentFestivalId: h.state.currentFestivalId,
      _cachedFestivalId: h.state.cachedFestivalId,
      guestPicks: h.state.guestPicks,
      guestInterests: h.state.guestInterests,
      selectFestival: h.selectFestival,
      isLoading: h.state.isLoading,
    }),
  });
  return { useFestivalStore };
});

vi.mock('@festie/shared/stores/festivalDataStore', () => ({ selectedViewerFor: () => h.state.selectViewer }));

vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ loadCrews: h.loadCrews, joinByCode: h.joinByCode }),
    { getState: () => ({ loadCrews: h.loadCrews }) },
  ),
}));

vi.mock('@festie/shared/services/api', () => ({ api: { get: h.apiGet } }));

vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

import { useFestivalLoader, readSignupRef, prefetchFestivalList, startSignedInHandoff } from './useFestivalLoader';

describe('useFestivalLoader session probe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = null;
    h.state.sessionChecked = false;
    h.state.hydrated = true;
    h.state.cb = null;
    h.state.currentFestival = null;
    h.state.currentProfile = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.isLoading = false;
    h.festivals = [];
  });

  it('probes once when no user is persisted, since the session cookie may exist', () => {
    h.state.user = null;
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).toHaveBeenCalledTimes(1);
  });

  it('calls checkSession when a user is persisted', () => {
    h.state.user = { id: 'u1' };
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).toHaveBeenCalledTimes(1);
  });

  it('skips the probe for a guest whose session the route guard already checked', () => {
    h.state.sessionChecked = true;
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).not.toHaveBeenCalled();
  });

  it('still re-verifies a persisted user after the guard checked', () => {
    h.state.user = { id: 'u1' };
    h.state.sessionChecked = true;
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).toHaveBeenCalledTimes(1);
  });

  it('skips the probe for a user the route guard just confirmed', () => {
    h.state.user = { id: 'u1' };
    h.state.sessionChecked = true;
    h.state.sessionVerified = true;
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).not.toHaveBeenCalled();
    h.state.sessionVerified = false;
  });

  it('waits for persist hydration before probing', () => {
    h.state.hydrated = false;
    h.state.user = { id: 'u1' };
    renderHook(() => useFestivalLoader());
    expect(h.checkSession).not.toHaveBeenCalled();
    h.state.cb?.(); // simulate onFinishHydration firing
    expect(h.checkSession).toHaveBeenCalledTimes(1);
  });
  it('refetches festivals when the auth user changes (sign-out)', async () => {
    h.state.user = { id: 'u1' };
    const { rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    h.loadFestivals.mockClear();
    h.state.user = null;
    rerender();
    await act(async () => {});
    expect(h.loadFestivals).toHaveBeenCalledTimes(1);
  });
});

describe('useFestivalLoader default pick', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = null;
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.isLoading = false;
    h.festivals = [{ id: 'f1', name: 'One' }, { id: 'f2', name: 'Two' }];
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    h.state.currentFestivalId = null;
    h.state.isLoading = false;
    h.festivals = [];
  });

  it('keeps a selection that is still loading', async () => {
    h.state.currentFestivalId = 'f2';
    h.state.isLoading = true;
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('retries a persisted id whose data never loaded', async () => {
    h.state.currentFestivalId = 'f2';
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('f2');
  });

  it('falls back to the default when the persisted id is not in the list', async () => {
    h.state.currentFestivalId = 'gone';
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).not.toHaveBeenCalledWith('gone');
  });
});

describe('useFestivalLoader boot order', () => {
  // A list request that stays pending inside the test and settles after it, so a later test does not join it.
  const hung: Array<() => void> = [];
  const never = () => new Promise<void>((resolve) => hung.push(resolve));

  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = null;
    h.state.hydrated = true;
    h.state.cachedFestival = { id: 'f1' };
    h.state.currentFestivalId = 'f1';
    h.state.isLoading = false;
    h.festivals = [{ id: 'f1', name: 'One' }, { id: 'f2', name: 'Two' }];
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.festivals = [];
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
    hung.splice(0).forEach((resolve) => resolve());
  });

  it('refreshes a guest cached festival while the list is still loading', () => {
    h.loadFestivals.mockImplementationOnce(never);
    renderHook(() => useFestivalLoader());
    expect(h.selectFestival).toHaveBeenCalledWith('f1');
  });

  it('does not refresh the cached festival a second time once the list arrives', async () => {
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
  });

  it('leaves a signed-in user to the revalidate effect, not the early refresh', () => {
    h.state.user = { id: 'u1' };
    h.loadFestivals.mockImplementationOnce(never);
    renderHook(() => useFestivalLoader());
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('does not refresh early before the auth store has hydrated', () => {
    h.state.hydrated = false;
    h.loadFestivals.mockImplementationOnce(never);
    renderHook(() => useFestivalLoader());
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('does not refresh early while offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    h.loadFestivals.mockImplementationOnce(never);
    renderHook(() => useFestivalLoader());
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('lets a deep link choose the festival instead of the cached one', async () => {
    window.history.pushState({}, '', '/?festival=f2');
    h.loadFestivals.mockImplementationOnce(never);
    renderHook(() => useFestivalLoader());
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('fetches nothing while festivals are deferred, then loads them when the visitor leaves', async () => {
    const { rerender } = renderHook(({ defer }) => useFestivalLoader({ deferFestivals: defer }), { initialProps: { defer: true } });
    await act(async () => {});
    expect(h.loadFestivals).not.toHaveBeenCalled();
    expect(h.selectFestival).not.toHaveBeenCalled();
    rerender({ defer: false });
    await act(async () => {});
    expect(h.loadFestivals).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).toHaveBeenCalledWith('f1');
  });

  it('does not refetch festivals when the visitor returns to a deferring page', async () => {
    const { rerender } = renderHook(({ defer }) => useFestivalLoader({ deferFestivals: defer }), { initialProps: { defer: false } });
    await act(async () => {});
    rerender({ defer: true });
    rerender({ defer: false });
    await act(async () => {});
    expect(h.loadFestivals).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
  });

  it('does not refetch a signed-in festival while deferred', async () => {
    h.state.user = { id: 'u1' };
    renderHook(() => useFestivalLoader({ deferFestivals: true }));
    await act(async () => {});
    expect(h.loadFestivals).not.toHaveBeenCalled();
  });

  it('honours a ?festival= link landed on a deferring page after the visitor leaves it', async () => {
    window.history.pushState({}, '', '/login?festival=f2');
    h.state.cachedFestival = null;
    const { rerender } = renderHook(({ defer }) => useFestivalLoader({ deferFestivals: defer }), { initialProps: { defer: true } });
    await act(async () => {});
    window.history.pushState({}, '', '/cards');
    rerender({ defer: false });
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('f2');
  });
});

describe('useFestivalLoader ?joinCrew consent gate', () => {
  beforeEach(() => {
    h.state.user = { id: 'u1' };
    h.state.currentFestival = { id: 'f1' };
    h.state.currentProfile = { id: 'p1' };
    sessionStorage.clear();
    window.history.pushState({}, '', '/?joinCrew=ABC123');
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('stages the code instead of auto-joining -- never calls joinByCode without explicit confirmation', async () => {
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.joinByCode).not.toHaveBeenCalled();
  });

  it('a guest with a pending code who signs in gets the code staged', async () => {
    window.history.pushState({}, '', '/');
    h.state.user = null;
    sessionStorage.setItem('fk.pendingJoinCrew', 'ABC123');
    const { result, rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(result.current.pendingJoinCode).toBeNull();
    h.state.user = { id: 'u1' };
    rerender();
    await act(async () => {});
    expect(result.current.pendingJoinCode).toBe('ABC123');
    expect(sessionStorage.getItem('fk.pendingJoinCrew')).toBeNull();
    expect(h.joinByCode).not.toHaveBeenCalled();
  });

  it('a guest who opens ?joinCrew=, goes to sign-up and signs in gets the code staged', async () => {
    h.state.user = null;
    const { result, rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(sessionStorage.getItem('fk.pendingJoinCrew')).toBe('ABC123');
    window.history.pushState({}, '', '/register');
    h.state.user = { id: 'u1' };
    rerender();
    await act(async () => {});
    expect(result.current.pendingJoinCode).toBe('ABC123');
    expect(sessionStorage.getItem('fk.pendingJoinCrew')).toBeNull();
  });

  it('drops a malformed code instead of staging it', async () => {
    window.history.pushState({}, '', '/?joinCrew=AB');
    const { result } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(result.current.pendingJoinCode).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('stages a signed-in visitor even before a festival is selected', async () => {
    h.state.currentFestival = null;
    const { result } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(result.current.pendingJoinCode).toBe('ABC123');
  });
});

describe('useFestivalLoader ?ref capture', () => {
  beforeEach(() => {
    h.state.user = null;
    sessionStorage.clear();
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('stores a valid ref lower-cased, and the first value wins', () => {
    window.history.pushState({}, '', '/?ref=Tiktok_1');
    renderHook(() => useFestivalLoader());
    window.history.pushState({}, '', '/?ref=other');
    renderHook(() => useFestivalLoader());
    expect(sessionStorage.getItem('festie-ref')).toBe('tiktok_1');
  });

  it('readSignupRef returns the stored ref for the register request', () => {
    expect(readSignupRef()).toBeUndefined();
    window.history.pushState({}, '', '/?ref=crew_share');
    renderHook(() => useFestivalLoader());
    expect(readSignupRef()).toBe('crew_share');
  });

  it('keeps the crew-invite ref when a ?joinCrew= code is in the same link', () => {
    window.history.pushState({}, '', '/?joinCrew=ABC123&ref=crew-invite');
    renderHook(() => useFestivalLoader());
    expect(readSignupRef()).toBe('crew-invite');
  });

  it('ignores an invalid ref', () => {
    window.history.pushState({}, '', '/?ref=bad%20ref!');
    renderHook(() => useFestivalLoader());
    expect(sessionStorage.getItem('festie-ref')).toBeNull();
  });
});

describe('useFestivalLoader ?festival deep link', () => {
  beforeEach(() => {
    h.state.user = null;
    h.festivals = [{ id: 'f1', name: 'One' }, { id: 'f2', name: 'Two' }];
    h.selectFestival.mockClear();
  });

  afterEach(() => {
    h.festivals = [];
    window.history.pushState({}, '', '/');
  });

  it('selects the linked festival, strips festival= and keeps ref=', async () => {
    window.history.pushState({}, '', '/?festival=f2&ref=festival-page#x');
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('f2');
    expect(window.location.search).toBe('?ref=festival-page');
    expect(window.location.hash).toBe('#x');
  });

  it('opens a linked festival missing from the active list (archived) and strips the param', async () => {
    window.history.pushState({}, '', '/?festival=archived-1');
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('archived-1');
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
  });

  it('falls back to the default pick when the linked festival fails to load', async () => {
    window.history.pushState({}, '', '/?festival=gone');
    h.selectFestival.mockRejectedValueOnce(new Error('404'));
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('gone');
    expect(h.selectFestival).toHaveBeenCalledTimes(2);
    expect(window.location.search).toBe('');
  });

  it('selects the linked festival on any non-editor path', async () => {
    window.history.pushState({}, '', '/wrap?festival=f2&x=1');
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledWith('f2');
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?x=1');
  });

  it('drops an id that matches no festival', async () => {
    window.history.pushState({}, '', '/?festival=../etc');
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalledWith('../etc');
    expect(window.location.search).toBe('');
  });

  it.each(['/admin?tab=festivals&festival=f2&view=import', '/manage?festival=f2'])(
    'leaves the festival editor link %s alone',
    async (url) => {
      window.history.pushState({}, '', url);
      renderHook(() => useFestivalLoader());
      await act(async () => {});
      expect(h.selectFestival).not.toHaveBeenCalledWith('f2');
      expect(window.location.search).toContain('festival=f2');
    },
  );
});

describe('useFestivalLoader follow link from /f/', () => {
  beforeEach(() => {
    sessionStorage.clear();
    h.state.user = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.festivals = [{ id: 'f1' }, { id: 'f2' }];
    h.selectFestival.mockClear();
  });

  afterEach(() => {
    h.state.user = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.festivals = [];
    window.history.pushState({}, '', '/');
  });

  it('keeps the linked festival selected, and the share tag, after the guest signs in', async () => {
    window.history.pushState({}, '', '/?festival=f2&ref=share-festival');
    const { rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenLastCalledWith('f2');
    expect(window.location.search).toBe('?ref=share-festival');

    // The guest signs up and the app returns to the stripped URL. The store keeps the selection (it persists).
    h.state.cachedFestival = { id: 'f2' };
    h.selectFestival.mockClear();
    h.state.user = { id: 'u1' };
    rerender();
    await act(async () => {});
    expect(h.selectFestival.mock.calls.map((call) => call[0])).not.toContain('f1');
    expect(readSignupRef()).toBe('share-festival');
  });

  it('does not pick the default while the linked select is still pending when a cookie session signs in', async () => {
    window.history.pushState({}, '', '/?festival=f2');
    const { rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenLastCalledWith('f2');

    // selectFestival('f2') has set currentFestivalId and isLoading but not currentFestival yet.
    h.state.currentFestivalId = 'f2';
    h.state.isLoading = true;
    h.selectFestival.mockClear();
    h.state.user = { id: 'u1' };
    rerender();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });
});

describe('useFestivalLoader history state', () => {
  afterEach(() => window.history.pushState({}, '', '/'));

  it('keeps the router history state when it strips ?festival=', async () => {
    h.state.user = null;
    h.festivals = [{ id: 'f2' }];
    window.history.pushState({ __TSR_index: 3 }, '', '/wrap?festival=f2');
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(window.location.search).toBe('');
    expect(window.history.state).toEqual({ __TSR_index: 3 });
    h.festivals = [];
  });
});

// The public festival list is kept for minutes, so each test starts on a clock past the last test's list.
let clock = Date.now();
function startFreshClock() {
  clock += 10 * 60_000;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
}

describe('useFestivalLoader shared loads', () => {
  const festival = (id: string, startDate = '2027-03-01') => ({ id, name: id, startDate, endDate: startDate });

  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = { id: 'u1' };
    h.state.hydrated = true;
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.cachedFestivalId = null;
    h.state.isAdmin = false;
    h.state.guestPicks = {};
    h.state.guestInterests = {};
    h.state.isLoading = false;
    h.festivals = [];
    h.apiGet.mockResolvedValue([]);
    window.history.pushState({}, '', '/');
    startFreshClock();
  });

  afterEach(() => {
    vi.useRealTimers();
    h.state.user = null;
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.cachedFestivalId = null;
    h.festivals = [];
  });

  it('asks for the same festival once when the boot effects both want it', async () => {
    // A new sign-in: the list effect picks the default while the profile effect sees the id it just set.
    let finish: () => void = () => {};
    h.selectFestival.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    h.festivals = [festival('dup-a')];
    h.state.currentFestival = { id: 'dup-a' };
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).toHaveBeenCalledWith('dup-a');
    finish();
  });

  it('loads the crews once for the handoff and the shell that follows', async () => {
    let finish: () => void = () => {};
    h.loadCrews.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    startSignedInHandoff();
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.loadCrews).toHaveBeenCalledTimes(1);
    finish();
  });

  it('does not reload a festival the handoff just loaded', async () => {
    h.state.currentFestivalId = 'done-a';
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    // The festival is now in the store, as after a real select.
    h.state.currentFestival = { id: 'done-a' };
    h.state.cachedFestival = { id: 'done-a' };
    h.state.cachedFestivalId = 'done-a';
    h.festivals = [festival('done-a')];
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
  });

  it('loads it again when the store no longer holds it (logout in between)', async () => {
    h.state.currentFestivalId = 'gone-a';
    startSignedInHandoff();
    await act(async () => {});
    h.state.currentFestival = { id: 'gone-a' }; // the profile effect wants it, the store cached nothing
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(2);
  });

  it('loads it again once a failed load has settled', async () => {
    h.state.currentFestivalId = 'fail-a';
    h.selectFestival.mockRejectedValueOnce(new Error('boom'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    startSignedInHandoff();
    await act(async () => {});
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('useFestivalLoader pending loads across sessions and festivals', () => {
  const festival = (id: string, startDate = '2027-03-01') => ({ id, name: id, startDate, endDate: startDate });
  // The session probe finds the user; `loadedFor` is whose profiles the store says its last select loaded.
  const signIn = (loadedFor: string) => {
    h.state.user = { id: 'u1' };
    h.state.selectViewer = loadedFor;
  };
  const pending = () => {
    let finish: () => void = () => {};
    h.selectFestival.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    return () => finish();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = { id: 'u1' };
    h.state.hydrated = true;
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.cachedFestivalId = null;
    h.state.selectViewer = null;
    h.festivals = [];
    h.loadFestivals.mockResolvedValue(undefined);
    window.history.pushState({}, '', '/');
    startFreshClock();
  });

  afterEach(() => {
    vi.useRealTimers();
    h.state.user = null;
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.selectViewer = null;
    h.festivals = [];
    window.history.pushState({}, '', '/');
  });

  it('does not hand a signed-in select to a guest after a logout', async () => {
    h.state.currentFestivalId = 'lo-a';
    const finish = pending();
    startSignedInHandoff();
    // Logout empties the stores; a guest's cached copy of the same festival refreshes at once.
    h.state.user = null;
    h.state.cachedFestival = { id: 'lo-a' };
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(2);
    finish();
  });

  it('shares a guest select with the user the session probe found', async () => {
    h.state.user = null;
    h.state.cachedFestival = { id: 'sw-a' };
    h.state.currentFestivalId = 'sw-a';
    const finish = pending();
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    signIn('u1');
    startSignedInHandoff();
    finish();
    await act(async () => {});
    // Shared: the store read the user after the festival returned, so it loaded this account's profiles.
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
  });

  it('selects again when a shared guest select loaded no profiles for the user now asking', async () => {
    h.state.user = null;
    h.state.cachedFestival = { id: 'gp-a' };
    h.state.currentFestivalId = 'gp-a';
    const finish = pending();
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    // The festival request had returned before the session probe did.
    signIn('guest');
    startSignedInHandoff();
    finish();
    await act(async () => {});
    expect(h.selectFestival).toHaveBeenCalledTimes(2);
  });

  it('starts a fresh select when the visitor switched festivals while one was pending', async () => {
    h.state.currentFestivalId = 'fs-a';
    const finish = pending();
    startSignedInHandoff();
    h.state.currentFestivalId = 'fs-b'; // the pending select of fs-a was superseded
    h.state.currentFestival = { id: 'fs-a' };
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival.mock.calls.filter(([id]) => id === 'fs-a')).toHaveLength(2);
    finish();
  });

  it('does not repeat a select that a screen made straight on the store', async () => {
    h.state.currentFestival = { id: 'ds-a' };
    h.state.selectViewer = 'u1';
    const { rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    h.state.currentFestival = { id: 'ds-b' }; // the festival picker's own select finished
    rerender();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('loads the profiles on login when the open festival was loaded for a guest', async () => {
    h.state.user = null;
    h.state.currentFestival = { id: 'gl-a' };
    h.state.selectViewer = 'guest';
    const { rerender } = renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
    h.state.user = { id: 'u1' };
    h.selectFestival.mockImplementationOnce(async () => {
      h.state.selectViewer = 'u1';
    });
    rerender();
    await act(async () => {});
    expect(h.selectFestival.mock.calls).toEqual([['gl-a']]);
  });

  it('shares one festival list request between the shell and the /set/<id> route', async () => {
    let finish: () => void = () => {};
    h.loadFestivals.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    renderHook(() => useFestivalLoader());
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.loadFestivals).toHaveBeenCalledTimes(1);
    finish();
  });

  it('asks for the list again after a logout, not sharing the signed-in request', async () => {
    let finish: () => void = () => {};
    h.loadFestivals.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    const first = renderHook(() => useFestivalLoader());
    first.unmount();
    h.state.user = null;
    renderHook(() => useFestivalLoader());
    await act(async () => {});
    expect(h.loadFestivals).toHaveBeenCalledTimes(2);
    finish();
  });

  describe('on a /set/<id> link', () => {
    it('leaves the default festival to the route', async () => {
      h.state.user = null;
      window.history.pushState({}, '', '/set/abc');
      h.festivals = [festival('set-a')];
      renderHook(() => useFestivalLoader());
      await act(async () => {});
      expect(h.loadFestivals).toHaveBeenCalledTimes(1);
      expect(h.selectFestival).not.toHaveBeenCalled();
    });

    it('still refreshes the festival the visitor already has open', async () => {
      h.state.user = null;
      window.history.pushState({}, '', '/set/abc');
      h.state.cachedFestival = { id: 'set-b' };
      h.state.currentFestivalId = 'set-b';
      h.festivals = [festival('set-b')];
      renderHook(() => useFestivalLoader());
      await act(async () => {});
      expect(h.selectFestival).toHaveBeenCalledWith('set-b');
    });

    it('picks the default festival on any other path', async () => {
      h.state.user = null;
      h.festivals = [festival('set-c')];
      renderHook(() => useFestivalLoader());
      await act(async () => {});
      expect(h.selectFestival).toHaveBeenCalledWith('set-c');
    });
  });
});

describe('startSignedInHandoff', () => {
  const festival = (id: string, startDate = '2027-03-01') => ({ id, name: id, startDate, endDate: startDate });

  beforeEach(() => {
    vi.clearAllMocks();
    h.state.user = { id: 'u2' };
    h.state.currentFestival = null;
    h.state.cachedFestival = null;
    h.state.currentFestivalId = null;
    h.state.cachedFestivalId = null;
    h.state.isAdmin = false;
    h.state.guestPicks = {};
    h.state.guestInterests = {};
    h.festivals = [];
    h.apiGet.mockResolvedValue([festival('later', '2027-09-01'), festival('sooner', '2027-03-01')]);
    window.history.pushState({}, '', '/');
    startFreshClock();
  });

  afterEach(() => {
    vi.useRealTimers();
    h.state.user = null;
    h.state.currentFestivalId = null;
    h.state.guestPicks = {};
    h.state.guestInterests = {};
    window.history.pushState({}, '', '/');
  });

  it('does nothing without a signed-in user', async () => {
    h.state.user = null;
    startSignedInHandoff();
    await act(async () => {});
    expect(h.loadCrews).not.toHaveBeenCalled();
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('loads the crews and the remembered festival without waiting for the shell', async () => {
    h.state.currentFestivalId = 'remembered';
    startSignedInHandoff();
    await act(async () => {});
    expect(h.loadCrews).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).toHaveBeenCalledWith('remembered');
    expect(h.apiGet).not.toHaveBeenCalled();
  });

  it('opens the default festival from the public list when none is remembered', async () => {
    startSignedInHandoff();
    await act(async () => {});
    expect(h.apiGet).toHaveBeenCalledWith('/festivals');
    expect(h.selectFestival).toHaveBeenCalledTimes(1);
    expect(h.selectFestival).toHaveBeenCalledWith('sooner');
  });

  it('uses the list the idle prefetch already loaded', async () => {
    prefetchFestivalList();
    await act(async () => {});
    startSignedInHandoff();
    // In the same call, not a promise tick later: the shell's renders would queue ahead of a tick.
    expect(h.selectFestival).toHaveBeenCalledWith('sooner');
    expect(h.apiGet).toHaveBeenCalledTimes(1);
  });

  it('reads the list again once it is old', async () => {
    prefetchFestivalList();
    await act(async () => {});
    vi.setSystemTime(clock + 6 * 60_000);
    startSignedInHandoff();
    await act(async () => {});
    expect(h.apiGet).toHaveBeenCalledTimes(2);
  });

  it('keeps the guest-pick merge order: leaves the festival to the shell when picks wait to merge', async () => {
    h.state.currentFestivalId = 'with-picks';
    h.state.guestPicks = { 'with-picks': { s1: 'must-see' } };
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
    expect(h.apiGet).not.toHaveBeenCalled();
    expect(h.loadCrews).toHaveBeenCalledTimes(1);
  });

  it('leaves the festival to the shell when marks wait to merge', async () => {
    h.state.currentFestivalId = 'with-marks';
    h.state.guestInterests = { 'with-marks': { a1: { state: 'open' } } };
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('leaves a ?festival= deep link to the shell', async () => {
    window.history.pushState({}, '', '/cards?festival=linked');
    h.state.currentFestivalId = 'remembered-b';
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
    expect(h.loadCrews).toHaveBeenCalledTimes(1);
  });

  it('leaves an admin to the shell, whose list includes unpublished festivals', async () => {
    h.state.isAdmin = true;
    startSignedInHandoff();
    await act(async () => {});
    expect(h.apiGet).not.toHaveBeenCalled();
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('does not pick when the visitor chose a festival while the list loaded', async () => {
    let resolveList: (v: unknown) => void = () => {};
    h.apiGet.mockImplementationOnce(() => new Promise((resolve) => (resolveList = resolve)));
    startSignedInHandoff();
    h.state.currentFestivalId = 'chosen';
    resolveList([festival('sooner')]);
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });

  it('survives a list that fails to load', async () => {
    h.apiGet.mockRejectedValueOnce(new Error('offline'));
    startSignedInHandoff();
    await act(async () => {});
    expect(h.selectFestival).not.toHaveBeenCalled();
  });
});

describe('prefetchFestivalList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.currentFestivalId = null;
    h.apiGet.mockResolvedValue([]);
    window.history.pushState({}, '', '/login');
    startFreshClock();
  });

  afterEach(() => {
    vi.useRealTimers();
    h.state.currentFestivalId = null;
    window.history.pushState({}, '', '/');
  });

  it('reads the list once, however often it is called', async () => {
    prefetchFestivalList();
    prefetchFestivalList();
    await act(async () => {});
    expect(h.apiGet).toHaveBeenCalledTimes(1);
  });

  it('skips the request when a festival is remembered', () => {
    h.state.currentFestivalId = 'remembered';
    prefetchFestivalList();
    expect(h.apiGet).not.toHaveBeenCalled();
  });

  it('skips the request for a deep link', () => {
    window.history.pushState({}, '', '/login?festival=linked');
    prefetchFestivalList();
    expect(h.apiGet).not.toHaveBeenCalled();
  });

  it('tries again after a failed read', async () => {
    h.apiGet.mockRejectedValueOnce(new Error('offline'));
    prefetchFestivalList();
    await act(async () => {});
    prefetchFestivalList();
    await act(async () => {});
    expect(h.apiGet).toHaveBeenCalledTimes(2);
  });
});
