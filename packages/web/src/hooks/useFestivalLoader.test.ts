import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// Shared mutable refs, hoisted so the vi.mock factories below can read them.
const h = vi.hoisted(() => ({
  checkSession: vi.fn(async () => {}),
  joinByCode: vi.fn(async () => {}),
  loadFestivals: vi.fn(async () => {}),
  selectFestival: vi.fn(async (_id: string) => {}),
  festivals: [] as { id: string; name?: string }[],
  state: {
    user: null as unknown,
    sessionChecked: false,
    hydrated: true,
    cb: null as null | (() => void),
    currentFestival: null as unknown,
    currentProfile: null as unknown,
    // What the festival store has persisted; getState() reads it.
    cachedFestival: null as unknown,
    currentFestivalId: null as string | null,
    isLoading: false,
  },
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

vi.mock('@festie/shared', () => {
  const authState = () => ({ user: h.state.user, sessionChecked: h.state.sessionChecked, checkSession: h.checkSession });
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
      isLoading: h.state.isLoading,
    }),
  });
  return { useFestivalStore };
});

vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) =>
    sel({ loadCrews: vi.fn(async () => {}), joinByCode: h.joinByCode }),
}));

vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

import { useFestivalLoader, readSignupRef } from './useFestivalLoader';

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
  const never = () => new Promise<void>(() => {});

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
