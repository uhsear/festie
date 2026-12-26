import { describe, it, expect, onTestFinished, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQueryClient } from '../test-utils';

const search = { from: 'tok123' as string | undefined };
const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useSearch: () => search,
  useLocation: () => ({ href: `/friend-picks?from=tok123${hash.value && `#${hash.value}`}`, hash: hash.value }),
}));
const hash = { value: '' };

const fetchSharedPicks = vi.fn();
vi.mock('@festie/shared/services', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchSharedPicks: (...a: unknown[]) => fetchSharedPicks(...a),
}));

const bulkSavePicks = vi.fn();
const restorePicks = vi.fn();
const joinFestival = vi.fn();
const storeState: Record<string, unknown> = {};
vi.mock('@festie/shared/stores', async (orig) => {
  const useFestivalStore = Object.assign((sel: (s: unknown) => unknown) => sel(storeState), {
    getState: () => storeState,
  });
  const useAuthStore = (sel: (s: unknown) => unknown) => sel({ user: authUser.value });
  return { ...(await orig<Record<string, unknown>>()), useFestivalStore, useAuthStore };
});
const authUser: { value: unknown } = { value: { id: 'u1' } };

const readOnly = vi.hoisted(() => ({ value: false }));
const ended = vi.hoisted(() => ({ value: false }));
vi.mock('@festie/shared/hooks', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useFestivalReadOnly: () => readOnly.value,
  useFestivalEnded: () => readOnly.value || ended.value,
}));

const toast = vi.fn();
const toastUndo = vi.fn();
const toastError = vi.fn();
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast, toastUndo, toastError }) }));

import { ApiClientError } from '@festie/shared/services';
import FriendPicksView from './friend-picks';

const payload = {
  username: 'alice',
  festivalName: 'EDC',
  festivalId: 'f1',
  picks: { s1: 'must', s2: 'want-to-see', s3: 'maybe' },
  festival: {
    stages: [{ id: 'st', name: 'Main', color: '#ff0000' }],
    days: [
      {
        label: 'Sat',
        date: '2026-09-05',
        sets: [
          { id: 's1', artist: 'One', stageId: 'st', dayIndex: 0, startTime: '20:00', endTime: '21:00' },
          { id: 's2', artist: 'Two', stageId: 'st', dayIndex: 0, startTime: '21:00', endTime: '22:00' },
          { id: 's3', artist: 'Three', stageId: 'st', dayIndex: 0, startTime: '22:00', endTime: '23:00' },
        ],
      },
    ],
    b2bSeparator: null,
  },
};

function renderView() {
  return renderWithQueryClient(<FriendPicksView />);
}

beforeEach(() => {
  vi.clearAllMocks();
  search.from = 'tok123';
  authUser.value = { id: 'u1' };
  readOnly.value = false;
  ended.value = false;
  Object.assign(storeState, {
    currentFestivalId: 'f1',
    festivals: [{ id: 'f1' }],
    isLoading: false,
    error: null,
    currentProfile: { festivalId: 'f1', picks: { s2: 'must' } },
    guestPicks: {},
    bulkSavePicks,
    restorePicks,
    selectFestival: vi.fn(),
    joinFestival,
  });
  bulkSavePicks.mockResolvedValue(1);
  restorePicks.mockResolvedValue(undefined);
  fetchSharedPicks.mockResolvedValue(payload);
});

describe('FriendPicksView', () => {
  it('shows a row skeleton with a banner slot for a guest while the picks load', () => {
    authUser.value = null;
    fetchSharedPicks.mockReturnValue(new Promise(() => {}));
    const { container } = renderView();
    expect(screen.getByRole('status')).toHaveTextContent('Loading picks…');
    expect(container.querySelectorAll('.h-\\[69px\\]')).toHaveLength(10);
    expect(container.querySelector('.h-\\[98px\\]')).toBeTruthy();
  });

  it('leaves out the guest banner slot for a signed-in viewer while the picks load', () => {
    fetchSharedPicks.mockReturnValue(new Promise(() => {}));
    const { container } = renderView();
    expect(screen.getByRole('status')).toHaveTextContent('Loading picks…');
    expect(container.querySelector('.h-\\[98px\\]')).toBeNull();
  });

  it('renders comparison counts', async () => {
    renderView();
    expect(await screen.findByText('1 in common · 2 only alice · 0 only you')).toBeTruthy();
  });

  it('draws a stage with no colour in a resolved fallback colour', async () => {
    fetchSharedPicks.mockResolvedValue({
      ...payload,
      festival: { ...payload.festival, stages: [{ id: 'st', name: 'Main', color: null }] },
    });
    const { container } = renderView();
    await screen.findByText('1 in common · 2 only alice · 0 only you');
    const rail = screen.getAllByText('Main')[0]!.querySelector<HTMLElement>('[aria-hidden="true"]')!;
    expect(rail.style.backgroundColor).toBe('var(--color-stage-fallback)');
    expect(container.innerHTML).not.toContain('var(--text-muted)');
  });

  it('shows no checkboxes for a guest', async () => {
    authUser.value = null;
    renderView();
    await screen.findByText('Sign in to compare these picks with yours.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it("compares a guest's device picks, still without checkboxes", async () => {
    authUser.value = null;
    Object.assign(storeState, { currentProfile: null, guestPicks: { f1: { s2: 'must' } } });
    renderView();
    expect(await screen.findByText('1 in common · 2 only alice · 0 only you')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('shows no checkboxes to a signed-in viewer who has guest picks but has not joined', async () => {
    Object.assign(storeState, { currentProfile: null, guestPicks: { f1: { s2: 'must' } } });
    renderView();
    await screen.findByText("You haven't joined EDC yet. Join it to compare and add picks.");
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('sends a guest to sign in or register and back to these picks', async () => {
    authUser.value = null;
    renderView();
    await screen.findByText('Sign in to compare these picks with yours.');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/login', search: { next: '/friend-picks?from=tok123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/register', search: { next: '/friend-picks?from=tok123' } });
  });

  it('tells a guest who came to add the picks to sign in to add them, and returns there', async () => {
    authUser.value = null;
    hash.value = 'add';
    onTestFinished(() => {
      hash.value = '';
    });
    renderView();
    await screen.findByText('Sign in to add these picks.');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/login', search: { next: '/friend-picks?from=tok123#add' } });
  });

  it('opens an add link at the add section even when the profile arrives after the picks', async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#add';
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
      window.location.hash = '';
    });
    Object.assign(storeState, { currentProfile: null });
    const { rerender } = renderView();
    await screen.findByText('Two');
    expect(scrollIntoView).not.toHaveBeenCalled();
    Object.assign(storeState, { currentProfile: { festivalId: 'f1', picks: { s2: 'must' } } });
    rerender(<FriendPicksView />);
    expect(await screen.findByRole('heading', { name: 'Add their picks to my picks' })).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toHaveAttribute('id', 'add');
  });

  it("does not open the add section on the other festival's profile while a switch loads", async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    window.location.hash = '#add';
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
      window.location.hash = '';
    });
    // The store sets the new festival id at once and keeps the old profile until the load ends.
    Object.assign(storeState, { currentProfile: { festivalId: 'f0', picks: { s2: 'must' } } });
    const { container, rerender } = renderView();
    await screen.findByText('Two');
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(container.querySelector('#add')).toBeNull();
    expect(screen.queryByText(/in common/)).toBeNull();
    Object.assign(storeState, { currentProfile: null });
    rerender(<FriendPicksView />);
    expect(await screen.findByRole('button', { name: 'Join this festival' })).toBeTruthy();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('asks a guest from an add link only to compare once the festival is over', async () => {
    authUser.value = null;
    ended.value = true;
    hash.value = 'add';
    onTestFinished(() => {
      hash.value = '';
    });
    renderView();
    await screen.findByText('Sign in to compare these picks with yours.');
    expect(screen.queryByText('Sign in to add these picks.')).toBeNull();
  });

  it('still compares on an archived festival, with nothing to tick or add', async () => {
    readOnly.value = true;
    const { container } = renderView();
    expect(await screen.findByText('1 in common · 2 only alice · 0 only you')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(container.querySelector('#add')).toBeNull();
    expect(screen.queryByRole('button', { name: /to my picks/ })).toBeNull();
    expect(screen.queryByText(/Their Must See picks are ticked/)).toBeNull();
  });

  it.each([
    { linked: 'finished', selected: 'live', date: '2020-09-05', line: 'Sign in to compare these picks with yours.' },
    { linked: 'live', selected: 'finished', date: '2999-09-05', line: 'Sign in to add these picks.' },
  ])('words the add link for its $linked festival while a $selected one is selected', async ({ selected, date, line }) => {
    authUser.value = null;
    ended.value = selected === 'finished';
    hash.value = 'add';
    onTestFinished(() => {
      hash.value = '';
    });
    Object.assign(storeState, { currentFestivalId: 'f2', currentProfile: null, festivals: [{ id: 'f1' }, { id: 'f2' }] });
    const days = payload.festival.days.map((day) => ({ ...day, date }));
    fetchSharedPicks.mockResolvedValue({ ...payload, festival: { ...payload.festival, days } });
    renderView();
    expect(await screen.findByText(/^Sign in to /)).toHaveTextContent(line);
  });

  it('pins the add bar outside the add section so it spans the whole list', async () => {
    const { container } = renderView();
    const bar = (await screen.findByRole('button', { name: 'Add 1 to my picks' })).parentElement!;
    expect(bar).toHaveClass('sticky', '-bottom-4');
    expect(container.querySelector('#add')!.contains(bar)).toBe(false);
  });

  it('adds ticked sets once per priority and undo restores previous picks', async () => {
    renderView();
    const addBtn = await screen.findByRole('button', { name: 'Add 1 to my picks' });
    fireEvent.click(screen.getByRole('checkbox', { name: /Three/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 to my picks' }));
    await waitFor(() => expect(bulkSavePicks).toHaveBeenCalledTimes(2));
    expect(bulkSavePicks).toHaveBeenCalledWith(['s1'], 'must');
    expect(bulkSavePicks).toHaveBeenCalledWith(['s3'], 'maybe');
    expect(addBtn).toBeTruthy();
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    expect(toastUndo.mock.calls[0]![0]).toBe('Added 2 picks.');
    toastUndo.mock.calls[0]![1]();
    await waitFor(() => expect(restorePicks).toHaveBeenCalledWith({ s1: undefined, s3: undefined }));
  });

  it('explains the pre-ticked picks in the header, before the list', async () => {
    renderView();
    const hint = await screen.findByText(/Their Must See picks are ticked/);
    expect(hint.closest('header')).not.toBeNull();
  });

  it('names the friend, not "Them", in the row marks, and adds no per-day landmarks', async () => {
    renderView();
    await screen.findByText('1 in common · 2 only alice · 0 only you');
    expect(screen.queryByText(/Them:/)).toBeNull();
    expect(screen.getAllByText(/alice: /).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });

  it('moves focus to the add heading after a successful add', async () => {
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 to my picks' }));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Add their picks to my picks' }));
  });

  it('keeps a disabled Add button once nothing is ticked, so focus has a target', async () => {
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 to my picks' }));
    const idle = await screen.findByRole('button', { name: 'Tick sets to add' });
    expect((idle as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when the friend has no picks in the lineup', async () => {
    fetchSharedPicks.mockResolvedValue({ ...payload, picks: {} });
    storeState.currentProfile = { festivalId: 'f1', picks: {} };
    renderView();
    expect(await screen.findByText('alice has no picks for EDC yet.')).toBeTruthy();
  });

  it('ticks sets on their own row and lists each set once', async () => {
    renderView();
    await screen.findByRole('button', { name: 'Add 1 to my picks' });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getAllByText('Three')).toHaveLength(1);
  });

  it('offers Try again on an offline error and refetches, but not on a dead link', async () => {
    fetchSharedPicks.mockRejectedValueOnce(new ApiClientError('offline', 0, 'NETWORK_ERROR'));
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1 in common · 2 only alice · 0 only you')).toBeTruthy();
    expect(fetchSharedPicks).toHaveBeenCalledTimes(2);
  });

  it('offers no Try again on a 404', async () => {
    fetchSharedPicks.mockRejectedValue(new ApiClientError('nope', 404, 'NOT_FOUND'));
    renderView();
    await screen.findByText('This link no longer works. Ask your friend for a new one.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('shows the 404 text', async () => {
    fetchSharedPicks.mockRejectedValue(new ApiClientError('nope', 404, 'NOT_FOUND'));
    renderView();
    expect(await screen.findByText('This link no longer works. Ask your friend for a new one.')).toBeTruthy();
  });

  it('offers Switch, not Open, when no festival is selected', async () => {
    Object.assign(storeState, { currentFestivalId: null, currentProfile: null });
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to EDC' }));
    expect(storeState.selectFestival).toHaveBeenCalledWith('f1');
    expect(screen.queryByText(/haven't joined/)).toBeNull();
  });

  it('offers no Switch while the festival list is still loading', async () => {
    Object.assign(storeState, { currentFestivalId: null, currentProfile: null, festivals: [] });
    renderView();
    await screen.findByText('Two');
    expect(screen.queryByRole('button', { name: 'Switch to EDC' })).toBeNull();
  });

  it('shows the not-joined banner when the festival matches but there is no profile', async () => {
    Object.assign(storeState, { currentProfile: null });
    renderView();
    expect(await screen.findByText("You haven't joined EDC yet. Join it to compare and add picks.")).toBeTruthy();
    // The page breaks long names anywhere; at 320 px with 200% text this label must not break inside a word.
    expect(screen.getByRole('button', { name: 'Join this festival' })).toHaveClass('break-normal');
  });

  it('joins from the not-joined banner, stays on the page and moves focus to Add', async () => {
    Object.assign(storeState, { currentProfile: null });
    const { rerender } = renderView();
    let joined!: () => void;
    joinFestival.mockImplementation(() => new Promise<void>((resolve) => (joined = resolve)));
    const button = await screen.findByRole('button', { name: 'Join this festival' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(joinFestival).toHaveBeenCalledTimes(1);
    expect(joinFestival).toHaveBeenCalledWith('f1');
    expect(button).toHaveTextContent('Joining…');
    Object.assign(storeState, { currentProfile: { festivalId: 'f1', picks: {} } });
    joined();
    rerender(<FriendPicksView />);
    expect(await screen.findByRole('button', { name: 'Add 1 to my picks' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Add their picks to my picks' })).toHaveFocus();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says so when the join fails, and keeps the button', async () => {
    Object.assign(storeState, { currentProfile: null });
    const failure = new Error('500');
    joinFestival.mockRejectedValue(failure);
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Join this festival' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(failure, "Couldn't join this festival. Try again."));
    expect(screen.getByRole('button', { name: 'Join this festival' })).toBeTruthy();
  });

  it('offers nothing to add or join once the festival is over, before it is archived', async () => {
    ended.value = true;
    const { container, unmount } = renderView();
    expect(await screen.findByText('1 in common · 2 only alice · 0 only you')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(container.querySelector('#add')).toBeNull();
    unmount();

    Object.assign(storeState, { currentProfile: null });
    renderView();
    await screen.findByText('Two');
    expect(screen.queryByText(/haven't joined/)).toBeNull();
  });

  it('does not ask a viewer without a profile to join an archived festival', async () => {
    readOnly.value = true;
    Object.assign(storeState, { currentProfile: null });
    renderView();
    await screen.findByText('Two');
    expect(screen.queryByText(/haven't joined/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Join this festival' })).toBeNull();
  });

  it('shows the bad-link text without fetching', () => {
    search.from = '../x';
    renderView();
    expect(screen.getByText("This link can't be read. Ask your friend to send it again.")).toBeTruthy();
    expect(fetchSharedPicks).not.toHaveBeenCalled();
  });

  it('gives a dead link a way out, with Create account only for guests', () => {
    search.from = '../x';
    const { unmount } = renderView();
    expect(screen.getByRole('button', { name: 'Open Festie' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
    unmount();
    authUser.value = null;
    renderView();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    authUser.value = { id: 'u1' };
  });
});
