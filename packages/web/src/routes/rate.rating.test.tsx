import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueryClient } from '../test-utils';
import RatePage from './rate';

// Rate your night with the real five steps. rate.test.tsx replaces them with one button.
const mocks = vi.hoisted(() => ({
  ratings: [] as { setId: string; rating: number; note: null }[],
  rateSet: vi.fn(),
  clearSetRating: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ festival: 'f1' }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('@festie/shared/services', () => ({
  isApiClientError: () => false,
  markCaught: async () => ({}),
  rateSet: mocks.rateSet,
  clearSetRating: mocks.clearSetRating,
  fetchFestivalRatings: async () => [...mocks.ratings],
  fetchCrowdRatings: async () => new Map(),
  fetchCrewRatings: async () => new Map(),
  fetchWrap: async () => {
    const row = { stageId: 'st1', stageName: 'Main', dayIndex: 0, startTime: '18:00', endTime: '19:00', note: null, rating: null, caught: null };
    return {
      festival: { id: 'f1', name: 'Past Fest', timeZone: 'UTC', days: [{ date: '2020-04-24', label: 'Friday' }] },
      planned: [
        { ...row, setId: 'a', artist: 'Artist A' },
        { ...row, setId: 'b', artist: 'Artist B' },
      ],
    };
  },
}));
vi.mock('@festie/shared/hooks', () => ({
  useFestival: () => ({ getStageColor: () => '#496ea2' }),
  useFestivalArchivedById: () => false,
}));
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: vi.fn() }) }));
vi.mock('../components/features/SetRatingSummary', () => ({ default: () => null }));
vi.mock('@festie/shared/stores', () => {
  const state = { user: { id: 'u1' }, currentFestival: { id: 'f1' }, festivals: [], isLoading: false, festivalsLoaded: true, error: null, sets: [], days: [], stages: [] };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useFestivalStore: hook, useAuthStore: hook };
});

const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
const step = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} `) });

describe('RatePage with the real five steps', () => {
  beforeEach(async () => {
    mocks.ratings = [];
    mocks.rateSet.mockReset().mockImplementation(async (setId: string, rating: number) => {
      mocks.ratings = [...mocks.ratings.filter((r) => r.setId !== setId), { setId, rating, note: null }];
    });
    mocks.clearSetRating.mockReset().mockResolvedValue(undefined);
    window.history.replaceState(null, '');
    renderWithQueryClient(<RatePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Saw it' }));
    await wait(410);
  });

  it('keeps the rating after a double tap on a step, and goes on to the next set', async () => {
    fireEvent.click(step('Fire'), { detail: 1 });
    await wait(120);
    expect(mocks.rateSet).toHaveBeenCalledExactlyOnceWith('a', 5, undefined);
    fireEvent.click(step('Fire'), { detail: 2 });
    expect(await screen.findByText('Artist B')).toBeInTheDocument();
    expect(mocks.clearSetRating).not.toHaveBeenCalled();
  });

  it('takes the rating away at a second press that comes later', async () => {
    mocks.rateSet.mockImplementationOnce(async (setId: string, rating: number) => {
      await new Promise((r) => setTimeout(r, 350));
      mocks.ratings = [{ setId, rating, note: null }];
    });
    fireEvent.click(step('Fire'), { detail: 1 });
    await wait(420);
    fireEvent.click(step('Fire'), { detail: 1 });
    await waitFor(() => expect(mocks.clearSetRating).toHaveBeenCalledExactlyOnceWith('a'));
    await wait(350);
    expect(screen.getByText('How was it?')).toBeInTheDocument();
  });

  it('counts a set whose first choice was saved when the second one was refused', async () => {
    const save = mocks.rateSet.getMockImplementation()!;
    mocks.rateSet.mockImplementationOnce(save).mockRejectedValueOnce(new Error('refused'));
    fireEvent.click(step('Good'));
    fireEvent.click(step('Nope'));
    await waitFor(() => expect(mocks.rateSet).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(step('Good')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(/^One set/)).toBeInTheDocument();
  });
});
