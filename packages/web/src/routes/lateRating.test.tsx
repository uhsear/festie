import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, renderWithQueryClient } from '../test-utils';
import CaughtPage from './caught';
import RatePage from './rate';

// Both pages with the real rating buttons, and a server that answers only when the test says so.
const server = vi.hoisted(() => ({
  answers: [] as { save: () => void; refuse: () => void }[],
  ratingsFail: false,
  reduceMotion: true,
  ratings: [] as { setId: string; rating: number }[],
  markCaught: vi.fn(async () => ({})),
  navigate: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ festival: 'f1' }),
  useNavigate: () => server.navigate,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('motion/react', () => ({ useReducedMotion: () => server.reduceMotion }));
vi.mock('@festie/shared/services', () => {
  const answer = () =>
    new Promise((resolve, reject) => server.answers.push({ save: () => resolve({}), refuse: () => reject(new Error('refused')) }));
  const row = { stageId: 'st1', stageName: 'Main', dayIndex: 0, startTime: '18:00', endTime: '19:00', note: null, rating: null, caught: null };
  return {
    api: { get: vi.fn() },
    isApiClientError: () => false,
    markCaught: server.markCaught,
    rateSet: vi.fn(answer),
    clearSetRating: vi.fn(answer),
    fetchFestivalRatings: async () => {
      if (server.ratingsFail) throw new Error('offline');
      return server.ratings;
    },
    fetchWrap: async () => ({
      festival: { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] },
      planned: [
        { ...row, setId: 'a', artist: 'Artist A' },
        { ...row, setId: 'c', artist: 'Artist C' },
        { ...row, setId: 'd', artist: 'Artist D' },
        { ...row, setId: 'b', artist: 'Artist B', rating: 4, caught: true },
      ],
      caughtExtra: [],
    }),
  };
});
vi.mock('@festie/shared/hooks', () => ({
  useFestivalArchivedById: () => false,
  useFestival: () => ({ getStageColor: () => '#496ea2' }),
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn() }) }));
vi.mock('../components/features/SetRatingSummary', () => ({ default: () => null }));
vi.mock('@festie/shared/stores', () => {
  const state = {
    user: { id: 'u1' },
    currentFestival: { id: 'f1' },
    festivals: [],
    isLoading: false,
    festivalsLoaded: true,
    error: null,
    sets: [],
    days: [],
    stages: [],
  };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useFestivalStore: hook, useAuthStore: hook };
});

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  server.answers = [];
  server.ratings = [];
  server.ratingsFail = false;
  server.reduceMotion = true;
  server.markCaught.mockClear();
  server.navigate.mockReset();
  server.navigate.mockImplementation(({ to, state }: { to: string; state?: (s: object) => object }) => {
    if (to === '/rate' && state) window.history.pushState(state((window.history.state as object | null) ?? {}), '');
  });
  window.history.pushState(null, '', window.location.href);
});

describe('a rating on Rate your night that is saved late', () => {
  async function rateTheFirstSet(client = createTestQueryClient()) {
    const page = renderWithQueryClient(<RatePage />, client);
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    await settle();
    press(/^Fire/);
    await waitFor(() => expect(server.answers).toHaveLength(1));
    return page;
  }
  const answerNow = async () => {
    server.ratings = [{ setId: 'a', rating: 5 }];
    server.answers[0]!.save();
    await settle();
  };

  it('goes on to the next set when the person waited for it', async () => {
    await rateTheFirstSet();
    await answerNow();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByText('Did you see it?')).toBeInTheDocument();
  });

  it('does not pull the person back after they left the page, and still counts', async () => {
    const client = createTestQueryClient();
    const { unmount } = await rateTheFirstSet(client);
    server.navigate.mockClear();
    unmount();
    await answerNow();
    expect(server.navigate).not.toHaveBeenCalled();

    // Back on the page: the same step, with the rating that was saved.
    renderWithQueryClient(<RatePage />, client);
    expect(await screen.findByText('1 of 3')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Fire/, pressed: true })).toBeInTheDocument();
    for (let i = 0; i < 3; i++) press('Skip');
    expect(screen.getByText('One set from Friday is on your list.')).toBeInTheDocument();
  });

  it('leaves the next set alone when the person skipped on and answered it', async () => {
    await rateTheFirstSet();
    press('Skip');
    press('Saw it');
    server.navigate.mockClear();
    await answerNow();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByText('How was it?')).toBeInTheDocument();
    expect(server.navigate).not.toHaveBeenCalled();
  });

  it('does not turn a newer Missed it into Saw it', async () => {
    await rateTheFirstSet();
    await act(async () => {
      const arrived = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
      window.history.back();
      await arrived;
    });
    press('Missed it');
    await answerNow();
    expect(server.markCaught).toHaveBeenLastCalledWith('a', false, 'u1');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
  });

  it('stays on the set when a second tap takes the rating away before the page moved on', async () => {
    server.reduceMotion = false;
    await rateTheFirstSet();
    await answerNow();
    press(/^Fire/);
    await waitFor(() => expect(server.answers).toHaveLength(2));
    await act(() => new Promise<void>((r) => setTimeout(r, 400)));
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Fire/, pressed: false })).toBeInTheDocument();
  });

  it('prints no hint under the five steps', async () => {
    await rateTheFirstSet();
    expect(screen.queryByText(/Tap to rate|You rated this/)).toBeNull();
  });
});

describe('a rating on What you caught while the ratings cannot load', () => {
  const PILL = 'Your rating for Artist B: Good. Change';

  async function openTheSteps() {
    server.ratingsFail = true;
    renderWithQueryClient(<CaughtPage />);
    fireEvent.click(await screen.findByRole('button', { name: PILL }));
    await settle();
  }
  const refuse = async () => {
    await waitFor(() => expect(server.answers).toHaveLength(1));
    server.answers[0]!.refuse();
    await settle();
  };
  const good = () => screen.getByRole('button', { name: /^Good/ });

  it('opens the steps with the rating of the row chosen, and puts it back when a new one is refused', async () => {
    await openTheSteps();
    expect(good()).toHaveAttribute('aria-pressed', 'true');
    press(/^Nope/);
    await waitFor(() => expect(good()).toHaveAttribute('aria-pressed', 'false'));
    await refuse();
    expect(good()).toHaveAttribute('aria-pressed', 'true');
  });

  it('clears the rating with a second tap, and puts it back when that is refused', async () => {
    await openTheSteps();
    press(/^Good/);
    await waitFor(() => expect(good()).toHaveAttribute('aria-pressed', 'false'));
    await refuse();
    expect(good()).toHaveAttribute('aria-pressed', 'true');
  });
});
