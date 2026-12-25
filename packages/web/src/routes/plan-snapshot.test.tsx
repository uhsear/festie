import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePlanSnapshot } from '@festie/shared/utils';

const apiGet = vi.fn();
const toast = vi.fn();
const toastUndo = vi.fn();
const toastError = vi.fn();
const bulkSavePicks = vi.fn();
const restorePicks = vi.fn();
const selectFestival = vi.fn();
const joinFestival = vi.fn();

// Mutable store state: each test sets who is signed in and which plan is loaded.
const authState: { user: { id: string } | null } = { user: null };
const festivalState: Record<string, unknown> = {};

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: { next?: string }; children: React.ReactNode }) => (
    <a href={search?.next ? `${to}?next=${encodeURIComponent(search.next)}` : to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@festie/shared/services', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args) },
  isApiClientError: (err: unknown) => !!err && typeof err === 'object' && 'status' in err,
}));

vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (select: (s: typeof authState) => unknown) => select(authState),
  useFestivalStore: Object.assign((select: (s: typeof festivalState) => unknown) => select(festivalState), {
    getState: () => ({ ...festivalState, bulkSavePicks, restorePicks, selectFestival, joinFestival }),
  }),
}));

vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast, toastUndo, toastError }) }));

import PlanSnapshotPage from './plan-snapshot';

const festival = {
  id: 'fest-1',
  name: 'Live Fest',
  stages: [{ id: 'st-1', name: 'Main Stage' }],
  days: [
    {
      id: 'd1',
      date: '2026-07-10',
      label: 'Friday',
      sets: [{ id: 'set-1', stageId: 'st-1', startTime: '21:30', endTime: '22:30', artist: 'Aurora' }],
    },
  ],
};

function setHash(hash: string) {
  window.location.hash = hash;
}

function snapshotHash(picks: Array<{ setId: string; priority: 'must' | 'want' | 'maybe' }>, withMeet = false) {
  return encodePlanSnapshot({
    festivalId: 'fest-1',
    festivalName: 'Snap Fest',
    picks,
    ...(withMeet ? { meetingPoint: { label: 'North gate', lat: 1.5, lng: 2.5 } } : {}),
  });
}

describe('PlanSnapshotPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockReset();
    setHash('');
    sessionStorage.clear();
    authState.user = null;
    for (const key of Object.keys(festivalState)) delete festivalState[key];
    Object.assign(festivalState, { currentFestivalId: null, currentProfile: null, sets: [], isLoading: false, error: null });
    bulkSavePicks.mockImplementation(async (ids: string[]) => ids.length);
    restorePicks.mockResolvedValue(undefined);
  });

  it('orders days by the festival and rows by start time, not by priority', async () => {
    apiGet.mockResolvedValue({
      ...festival,
      days: [
        { id: 'd1', date: '2026-07-10', label: 'Friday', sets: [
          { id: 'a', stageId: 'st-1', startTime: '22:00', artist: 'Late' },
          { id: 'b', stageId: 'st-1', startTime: '18:00', artist: 'Early' },
        ] },
        { id: 'd2', date: '2026-07-11', label: 'Saturday', sets: [{ id: 'c', stageId: 'st-1', startTime: '20:00', artist: 'Sat' }] },
      ],
    });
    setHash(snapshotHash([
      { setId: 'c', priority: 'must' },
      { setId: 'a', priority: 'want' },
      { setId: 'b', priority: 'maybe' },
    ]));
    render(<PlanSnapshotPage />);
    await screen.findByText('Early');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Friday', 'Saturday']);
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Early')).toBeLessThan(text.indexOf('Late'));
  });

  it('renders picks by day from the festival, with the meeting point link', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(snapshotHash([{ setId: 'set-1', priority: 'must' }], true));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('Aurora')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live Fest' })).toBeInTheDocument();
    expect(screen.getByText('Friday')).toBeInTheDocument();
    expect(screen.getByText(/Main Stage/)).toHaveTextContent('Must See');
    expect(screen.getByRole('link', { name: 'Meet at North gate, opens in a new tab' })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=1.5,2.5',
    );
    expect(apiGet).toHaveBeenCalledWith('/festivals/fest-1');
    expect(screen.getByRole('link', { name: /create/i })).toHaveClass('text-text-primary');
    await waitFor(() => expect(document.title).toBe('Live Fest picks \u00b7 Festie'));
  });

  it.each(['', 'garbage!!', 'a'.repeat(5000)])('shows the unreadable state for hash %#', (hash) => {
    setHash(hash);
    render(<PlanSnapshotPage />);
    expect(screen.getByText("This code can't be read")).toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('shows the snapshot name, count and offline line when the fetch fails', async () => {
    apiGet.mockRejectedValue(new Error('offline'));
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('Connect to the internet to see set names and times.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Snap Fest' })).toBeInTheDocument();
    expect(screen.getByText(/1 set$/)).toBeInTheDocument();
  });

  it.each([[3, 3], [25, 10]])('draws one 45 px loading row per pick, capped at 10, for %i picks', (picks, rows) => {
    apiGet.mockReturnValue(new Promise(() => {}));
    setHash(snapshotHash(Array.from({ length: picks }, (_, i) => ({ setId: `set-${i}`, priority: 'want' as const }))));
    render(<PlanSnapshotPage />);
    const loading = screen.getByTestId('plan-snapshot-loading');
    expect(loading.querySelectorAll('.h-\\[45px\\]')).toHaveLength(rows);
  });

  it('shows a loading status, then refetches on Try again after an offline failure', async () => {
    apiGet.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(festival);
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Loading the lineup');
    expect(screen.getByText("A friend's picks")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Aurora')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it('collapses days past the first two behind a disclosure and labels days by their heading', async () => {
    const day = (n: number) => ({
      id: `d${n}`,
      date: `2026-07-1${n}`,
      label: `Day ${n}`,
      sets: [{ id: `s${n}`, artistName: `Artist ${n}`, stageId: 'st-1', startTime: null }],
    });
    apiGet.mockResolvedValue({ ...festival, days: [day(1), day(2), day(3)] });
    setHash(snapshotHash([1, 2, 3].map((n) => ({ setId: `s${n}`, priority: 'want' as const }))));
    render(<PlanSnapshotPage />);
    expect(await screen.findByRole('region', { name: 'Day 1' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Day 3' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Show 1 more day \(1 set\)/ }));
    expect(screen.getByRole('region', { name: 'Day 3' })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Show fewer days' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(toggle);
    expect(screen.queryByRole('region', { name: 'Day 3' })).toBeNull();
    expect(screen.getByRole('button', { name: /Show 1 more day/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('announces the offline and gone states and moves focus to the loading status on retry', async () => {
    apiGet.mockRejectedValueOnce(new Error('offline')).mockReturnValue(new Promise(() => {}));
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Connect to the internet');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('plan-snapshot-loading')).toHaveFocus();
  });

  it('offers Start your own picks under the gone message and in the unreadable state', async () => {
    apiGet.mockRejectedValue({ status: 404 });
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    const { unmount } = render(<PlanSnapshotPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer available');
    expect(screen.getAllByRole('link', { name: 'Start your own picks' })).toHaveLength(1);
    unmount();
    setHash('garbage');
    render(<PlanSnapshotPage />);
    expect(screen.getByRole('link', { name: 'Start your own picks' })).toBeInTheDocument();
    expect(document.title).toBe("Code can't be read · Festie");
  });

  it('counts picks missing from the lineup', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(
      snapshotHash([
        { setId: 'set-1', priority: 'must' },
        { setId: 'gone-1', priority: 'maybe' },
        { setId: 'gone-2', priority: 'maybe' },
      ]),
    );
    render(<PlanSnapshotPage />);
    await waitFor(() => expect(screen.getByText('2 picks are no longer in the lineup.')).toBeInTheDocument());
    expect(screen.getByText(/1 set$/)).toBeInTheDocument();
  });

  it('says the festival is gone on a 404, not that the viewer is offline', async () => {
    apiGet.mockRejectedValue({ status: 404 });
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('This festival is no longer available.')).toBeInTheDocument();
    expect(screen.queryByText('Connect to the internet to see set names and times.')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Add to my picks' })).toBeNull();
    expect(screen.queryByText(/0 sets/)).toBeNull();
  });

  it('titles a meeting-point-only code by its meeting point, not "0 sets"', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(snapshotHash([], true));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText("A friend's meeting point")).toBeInTheDocument();
    expect(screen.queryByText(/0 sets/)).toBeNull();
    expect(screen.getByRole('link', { name: /Meet at North gate/ }).querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('formats a day with no label from its date, not as a raw ISO string', async () => {
    apiGet.mockResolvedValue({
      ...festival,
      days: [{ id: 'd1', date: '2026-07-10', sets: [{ id: 'set-1', stageId: 'st-1', startTime: '21:30', artist: 'Aurora' }] }],
    });
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Friday, Jul 10' })).toBeInTheDocument();
    expect(screen.queryByText('2026-07-10')).toBeNull();
  });

  it('says something went wrong on a server error, not that the viewer is offline', async () => {
    apiGet.mockRejectedValue({ status: 500 });
    setHash(snapshotHash([{ setId: 'set-1', priority: 'want' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side. Try again.');
    expect(screen.queryByText('Connect to the internet to see set names and times.')).toBeNull();
  });

  it('renders the Plan B line from a v2 code', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(
      encodePlanSnapshot({
        festivalId: 'fest-1',
        festivalName: 'Snap Fest',
        picks: [{ setId: 'set-1', priority: 'must' }],
        planB: 'Top of the hour',
      }),
    );
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('If we lose each other: Top of the hour')).toBeInTheDocument();
  });

  it('renders a v1 code without a Plan B line', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(snapshotHash([{ setId: 'set-1', priority: 'must' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('Aurora')).toBeInTheDocument();
    expect(screen.queryByText(/If we lose each other/)).toBeNull();
  });

  it('switches to another plan when only the hash changes', async () => {
    apiGet.mockResolvedValue(festival);
    setHash(snapshotHash([{ setId: 'set-1', priority: 'must' }]));
    render(<PlanSnapshotPage />);
    expect(await screen.findByText('Aurora')).toBeInTheDocument();
    expect(screen.getByText(/A friend's picks · 1 set$/)).toBeInTheDocument();

    apiGet.mockResolvedValue({ ...festival, id: 'fest-2', name: 'Other Fest', days: [] });
    act(() => {
      window.location.hash = encodePlanSnapshot({
        festivalId: 'fest-2',
        festivalName: 'Other Fest',
        picks: [{ setId: 'x', priority: 'want' }],
      });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Other Fest' })).toBeInTheDocument();
    expect(screen.queryByText('Aurora')).toBeNull();
    expect(apiGet).toHaveBeenLastCalledWith('/festivals/fest-2');
  });

  describe('import into my picks', () => {
    const loadedPlan = (picks: Record<string, string> = {}) => {
      authState.user = { id: 'u1' };
      Object.assign(festivalState, {
        currentFestivalId: 'fest-1',
        currentProfile: { id: 'p1', festivalId: 'fest-1', picks },
        sets: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      });
    };
    const threePicks = () =>
      snapshotHash([
        { setId: 'a', priority: 'must' },
        { setId: 'b', priority: 'want' },
        { setId: 'c', priority: 'must' },
      ]);

    it('sends a signed-out visitor to sign in and back to the same /p link', async () => {
      apiGet.mockResolvedValue(festival);
      const hash = snapshotHash([{ setId: 'set-1', priority: 'must' }]);
      setHash(hash);
      render(<PlanSnapshotPage />);
      const back = encodeURIComponent('/p');
      expect(screen.getByText('Sign in to add these picks.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/login?next=${back}`);
      expect(screen.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', `/register?next=${back}`);
      expect(bulkSavePicks).not.toHaveBeenCalled();
      // The picks never go into the return path, which is a query string the server and its logs see.
      expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).not.toContain(hash);
      // Stashed when the page opens, so it survives the page re-mounting while the router leaves it.
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
      await userEvent.click(screen.getByRole('link', { name: 'Sign in' }));
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
    });

    it('keeps the stash when the page re-mounts before sign-in finishes', () => {
      apiGet.mockResolvedValue(festival);
      const hash = snapshotHash([{ setId: 'set-1', priority: 'must' }]);
      setHash(hash);
      render(<PlanSnapshotPage />).unmount();
      render(<PlanSnapshotPage />);
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
    });

    it('restores the stashed snapshot on the way back from sign-in', async () => {
      apiGet.mockResolvedValue(festival);
      const picks = Array.from({ length: 20 }, (_, i) => ({ setId: `set-${i}-${'x'.repeat(30)}`, priority: 'want' as const }));
      const hash = snapshotHash(picks);
      expect(hash.length).toBeGreaterThan(512);
      setHash(hash);
      const first = render(<PlanSnapshotPage />);
      const signIn = screen.getByRole('link', { name: 'Sign in' });
      expect(signIn).toHaveAttribute('href', `/login?next=${encodeURIComponent('/p')}`);
      await userEvent.click(signIn);
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
      first.unmount();

      setHash('');
      render(<PlanSnapshotPage />);
      expect(screen.getByRole('heading', { name: 'Snap Fest' })).toBeInTheDocument();
      expect(screen.getByText(/A friend's picks/)).toBeInTheDocument();
      // Still signed out: the stash stays until sign-in finishes.
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
    });

    it('keeps the stash when the page re-mounts at /login with no hash and nobody signed in', () => {
      apiGet.mockResolvedValue(festival);
      const hash = snapshotHash([{ setId: 'set-1', priority: 'must' }]);
      setHash(hash);
      render(<PlanSnapshotPage />).unmount();
      setHash('');
      render(<PlanSnapshotPage />);
      expect(screen.getByRole('heading', { name: 'Snap Fest' })).toBeInTheDocument();
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBe(hash);
    });

    it('drops the stash once the viewer is signed in', () => {
      apiGet.mockResolvedValue(festival);
      sessionStorage.setItem('fk.pendingPlanSnapshot', snapshotHash([{ setId: 'set-1', priority: 'must' }]));
      authState.user = { id: 'u1' };
      setHash('');
      render(<PlanSnapshotPage />);
      expect(sessionStorage.getItem('fk.pendingPlanSnapshot')).toBeNull();
    });

    it('adds the new picks once, by priority, and offers undo', async () => {
      apiGet.mockResolvedValue(festival);
      loadedPlan({ b: 'must' });
      setHash(threePicks());
      render(<PlanSnapshotPage />);
      expect(bulkSavePicks).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Add 2 to my picks' }));
      await waitFor(() => expect(bulkSavePicks).toHaveBeenCalledWith(['a', 'c'], 'must'));
      expect(bulkSavePicks).toHaveBeenCalledTimes(1);
      expect(toastUndo).toHaveBeenCalledWith('Added 2 picks to your picks.', expect.any(Function));
      toastUndo.mock.calls[0]![1]();
      await waitFor(() => expect(restorePicks).toHaveBeenCalledWith({ a: undefined, c: undefined }));
    });

    it('after Add, focuses a status line and links to My picks', async () => {
      apiGet.mockResolvedValue(festival);
      loadedPlan({ b: 'must' });
      setHash(threePicks());
      render(<PlanSnapshotPage />);
      await userEvent.click(screen.getByRole('button', { name: 'Add 2 to my picks' }));
      const status = await screen.findByText('Added 2 picks to your picks.');
      expect(status).toHaveFocus();
      expect(screen.getByRole('link', { name: 'View my picks' })).toBeInTheDocument();
    });

    it('says so when the viewer already has every pick', async () => {
      apiGet.mockResolvedValue(festival);
      loadedPlan({ a: 'must', b: 'must', c: 'must' });
      setHash(threePicks());
      render(<PlanSnapshotPage />);
      expect(screen.getByText('You already have all of these picks.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    });

    it('says the plan is empty rather than that the viewer has every pick', () => {
      apiGet.mockResolvedValue(festival);
      loadedPlan();
      setHash(snapshotHash([]));
      render(<PlanSnapshotPage />);
      expect(screen.getByText('This code has no picks yet.')).toBeInTheDocument();
      expect(screen.queryByText('You already have all of these picks.')).toBeNull();
    });

    it('shows a loading state, not "already have all", while the festival is still loading', async () => {
      apiGet.mockResolvedValue(festival);
      // selectFestival has set the id; the old festival's profile and sets are still in the store.
      authState.user = { id: 'u1' };
      Object.assign(festivalState, {
        currentFestivalId: 'fest-1',
        currentProfile: { id: 'p0', festivalId: 'other', picks: {} },
        sets: [{ id: 'z' }],
        isLoading: true,
      });
      setHash(threePicks());
      const first = render(<PlanSnapshotPage />);
      expect(within(screen.getByRole('region', { name: 'Add to my picks' })).getByRole('status')).toHaveTextContent('Loading your picks');
      expect(screen.queryByText('You already have all of these picks.')).toBeNull();
      first.unmount();

      festivalState.isLoading = false;
      festivalState.error = 'offline';
      render(<PlanSnapshotPage />);
      expect(screen.getByText(/Couldn't load your picks/)).toBeInTheDocument();
      expect(screen.queryByText('You already have all of these picks.')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(selectFestival).toHaveBeenCalledWith('fest-1');
    });

    it('offers to switch when another festival is open, then to join when there is no profile', async () => {
      apiGet.mockResolvedValue(festival);
      loadedPlan();
      festivalState.currentFestivalId = 'other';
      setHash(threePicks());
      const first = render(<PlanSnapshotPage />);
      await userEvent.click(screen.getByRole('button', { name: 'Switch to Snap Fest' }));
      expect(selectFestival).toHaveBeenCalledWith('fest-1');
      first.unmount();

      festivalState.currentFestivalId = 'fest-1';
      festivalState.currentProfile = null;
      render(<PlanSnapshotPage />);
      expect(screen.getByText(/You haven't joined Snap Fest yet/)).toBeInTheDocument();
      joinFestival.mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce('p1');
      await userEvent.click(screen.getByRole('button', { name: 'Join this festival' }));
      expect(joinFestival).toHaveBeenCalledWith('fest-1');
      expect(toastError).toHaveBeenCalledWith(expect.any(Error), "Couldn't join this festival. Try again.");
      await userEvent.click(screen.getByRole('button', { name: 'Join this festival' }));
      expect(joinFestival).toHaveBeenCalledTimes(2);
    });
  });
});

describe('font-size tokens', () => {
  it('uses only var(--font-size-N) tokens that theme.generated.css defines', () => {
    const theme = readFileSync(resolve(process.cwd(), 'src/styles/theme.generated.css'), 'utf8');
    const defined = new Set([...theme.matchAll(/(--font-size-\d+):/g)].map((m) => m[1]));
    const source = readFileSync(resolve(process.cwd(), 'src/routes/plan-snapshot.tsx'), 'utf8');
    const used = [...source.matchAll(/var\((--font-size-\d+)\)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const token of used) expect(defined.has(token), token).toBe(true);
  });
});
