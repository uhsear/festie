import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import CaughtPage from './caught';

// The rating of a row with the real five steps. caught.test.tsx replaces them with one button.
const mocks = vi.hoisted(() => ({
  ratings: [] as { setId: string; rating: number; note: null }[],
  rateSet: vi.fn(),
  clearSetRating: vi.fn(),
  markCaught: vi.fn(async () => ({})),
  toastError: vi.fn(),
  /** Holds the next list back until it resolves. */
  listWaits: undefined as Promise<void> | undefined,
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ festival: 'f1' }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('@festie/shared/services', () => ({
  api: { get: vi.fn() },
  isApiClientError: () => false,
  markCaught: mocks.markCaught,
  rateSet: mocks.rateSet,
  clearSetRating: mocks.clearSetRating,
  fetchFestivalRatings: async () => [...mocks.ratings],
  fetchWrap: async () => {
    await mocks.listWaits;
    const row = { stageId: 'st1', stageName: 'Main', dayIndex: 0, startTime: '18:00', endTime: '19:00', note: null };
    return {
      festival: { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] },
      planned: [
        { ...row, setId: 'a', artist: 'Artist A', rating: null, caught: null },
        { ...row, setId: 'b', artist: 'Artist B', rating: 4, caught: true },
      ],
      caughtExtra: [],
    };
  },
}));
vi.mock('@festie/shared/hooks', () => ({ useFestivalArchivedById: () => false }));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: mocks.toastError }) }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn() }) }));
vi.mock('@festie/shared/stores', () => {
  const state = { user: { id: 'u1' }, currentFestival: { id: 'f1' }, festivals: [], isLoading: false, festivalsLoaded: true, error: null, sets: [], days: [], stages: [] };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useFestivalStore: hook, useAuthStore: hook };
});

const pill = (name: string, word: string) => ({ name: `Your rating for ${name}: ${word}. Change` });

describe('CaughtPage, the rating of a row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.ratings = [{ setId: 'b', rating: 4, note: null }];
    mocks.listWaits = undefined;
    mocks.rateSet.mockImplementation(async (setId: string, rating: number) => {
      mocks.ratings = [...mocks.ratings.filter((r) => r.setId !== setId), { setId, rating, note: null }];
    });
    mocks.clearSetRating.mockImplementation(async (setId: string) => {
      mocks.ratings = mocks.ratings.filter((r) => r.setId !== setId);
    });
  });

  it('Saw it opens the five steps with their words, and a choice folds them to one pill that takes the focus', async () => {
    renderWithQueryClient(<CaughtPage />);
    const saw = await screen.findByRole('button', { name: 'Saw it, Artist A' });
    expect(screen.queryByRole('group', { name: 'Rate Artist A' })).toBeNull();
    fireEvent.click(saw);
    const steps = screen.getByRole('group', { name: 'Rate Artist A' });
    expect(steps).toHaveTextContent('NopeMehOkayGoodFire');

    const fire = screen.getByRole('button', { name: 'Fire (5 of 5)' });
    fire.focus();
    fireEvent.click(fire);
    const folded = await screen.findByRole('button', pill('Artist A', 'Fire'));
    expect(folded).toHaveTextContent('Fire');
    await waitFor(() => expect(folded).toHaveFocus());
    expect(screen.queryByRole('group', { name: 'Rate Artist A' })).toBeNull();
    expect(mocks.rateSet).toHaveBeenCalledWith('a', 5, undefined);
  });

  it('a tap on the pill opens the steps again on the chosen one, and a second tap there takes the rating away', async () => {
    renderWithQueryClient(<CaughtPage />);
    fireEvent.click(await screen.findByRole('button', pill('Artist B', 'Good')));
    const good = await screen.findByRole('button', { name: 'Good (4 of 5)', pressed: true });
    expect(screen.queryByRole('button', pill('Artist B', 'Good'))).toBeNull();
    fireEvent.click(good);
    await waitFor(() => expect(mocks.clearSetRating).toHaveBeenCalledWith('b'));
    expect(await screen.findByRole('button', { name: 'Good (4 of 5)', pressed: false })).toBeInTheDocument();
    expect(screen.queryByRole('button', pill('Artist B', 'Good'))).toBeNull();
  });

  it.each([
    ['a new choice', 'Nope (1 of 5)', 1],
    ['a rating taken away', 'Good (4 of 5)', null],
  ])('keeps %s when a list that was asked for before arrives after it', async (_case, step, rating) => {
    const client = createTestQueryClient();
    renderWithQueryClient(<CaughtPage />, client);
    fireEvent.click(await screen.findByRole('button', pill('Artist B', 'Good')));
    await screen.findByRole('button', { name: 'Good (4 of 5)', pressed: true });
    let arrive = () => {};
    mocks.listWaits = new Promise((done) => (arrive = done));
    void client.invalidateQueries({ queryKey: ['wrap', 'f1'] });
    fireEvent.click(screen.getByRole('button', { name: step }));
    await waitFor(() => expect(mocks.rateSet.mock.calls.length + mocks.clearSetRating.mock.calls.length).toBe(1));
    arrive();
    await new Promise((r) => setTimeout(r, 50));
    expect(client.getQueryData(['wrap', 'f1'])).toMatchObject({ planned: [{ setId: 'a' }, { setId: 'b', rating }] });
  });

  it('keeps a mark when a list that was asked for before arrives after it', async () => {
    const client = createTestQueryClient();
    renderWithQueryClient(<CaughtPage />, client);
    const missed = await screen.findByRole('button', { name: 'Missed it, Artist A' });
    let arrive = () => {};
    mocks.listWaits = new Promise((done) => (arrive = done));
    void client.invalidateQueries({ queryKey: ['wrap', 'f1'] });
    fireEvent.click(missed);
    arrive();
    await new Promise((r) => setTimeout(r, 50));
    expect(missed).toHaveAttribute('aria-pressed', 'true');
  });

  it('takes a refused mark back, also when a rating stops the new list', async () => {
    renderWithQueryClient(<CaughtPage />);
    const missed = await screen.findByRole('button', { name: 'Missed it, Artist A' });
    fireEvent.click(screen.getByRole('button', pill('Artist B', 'Good')));
    mocks.markCaught.mockRejectedValueOnce(new Error('refused'));
    mocks.listWaits = new Promise(() => {});
    fireEvent.click(missed);
    expect(missed).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Nope (1 of 5)' }));
    await waitFor(() => expect(mocks.rateSet).toHaveBeenCalledWith('b', 1, undefined));
    expect(missed).toHaveAttribute('aria-pressed', 'false');
  });

  it('counts a double tap once: on a step, on the pill and on a mark', async () => {
    const tap = (button: HTMLElement) => fireEvent.click(button, { detail: 1 });
    const pause = () => new Promise((r) => setTimeout(r, 420));
    renderWithQueryClient(<CaughtPage />);
    // The steps open where the pill was, so the second tap lands on one of them.
    tap(await screen.findByRole('button', pill('Artist B', 'Good')));
    tap(screen.getByRole('button', { name: 'Nope (1 of 5)' }));
    await pause();
    expect(mocks.rateSet).not.toHaveBeenCalled();

    const good = screen.getByRole('button', { name: 'Good (4 of 5)' });
    tap(good);
    await waitFor(() => expect(good).toHaveAttribute('aria-pressed', 'false'));
    tap(good);
    await pause();
    expect(mocks.clearSetRating).toHaveBeenCalledTimes(1);
    expect(mocks.rateSet).not.toHaveBeenCalled();

    const missed = screen.getByRole('button', { name: 'Missed it, Artist A' });
    tap(missed);
    tap(missed);
    expect(missed).toHaveAttribute('aria-pressed', 'true');
    await pause();
    tap(missed);
    expect(missed).toHaveAttribute('aria-pressed', 'false');
  });

  it('takes a quick press at another place, also when the button pressed before is gone', async () => {
    renderWithQueryClient(<CaughtPage />);
    fireEvent.click(await screen.findByRole('button', pill('Artist B', 'Good')), { detail: 1, clientX: 40, clientY: 200 });
    fireEvent.click(screen.getByRole('button', { name: 'Nope (1 of 5)' }), { detail: 1, clientX: 140, clientY: 200 });
    await waitFor(() => expect(mocks.rateSet).toHaveBeenCalledWith('b', 1, undefined));
  });

  it('keeps the old rating when the new one is not saved', async () => {
    mocks.rateSet.mockRejectedValue(new Error('refused'));
    const client = createTestQueryClient();
    renderWithQueryClient(<CaughtPage />, client);
    fireEvent.click(await screen.findByRole('button', pill('Artist B', 'Good')));
    await screen.findByRole('button', { name: 'Good (4 of 5)', pressed: true });
    fireEvent.click(screen.getByRole('button', { name: 'Nope (1 of 5)' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Good (4 of 5)', pressed: true })).toBeInTheDocument();
    // The list keeps it too, so the pill shows it the next time.
    expect(client.getQueryData(['wrap', 'f1'])).toMatchObject({ planned: [{ setId: 'a' }, { setId: 'b', rating: 4 }] });
  });
});
