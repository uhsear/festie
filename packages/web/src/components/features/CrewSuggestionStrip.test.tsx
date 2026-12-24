import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const savePick = vi.fn((..._a: unknown[]) => Promise.resolve());
const removePick = vi.fn((..._a: unknown[]) => Promise.resolve());
const toastUndo = vi.fn();
const toastError = vi.fn();

const alpha = { id: 'a', festivalId: 'f1', stageId: 'st1', artist: 'Alpha', dayIndex: 0, startTime: '14:00', endTime: '15:00' };
const beta = { id: 'b', festivalId: 'f1', stageId: 'st1', artist: 'Beta', dayIndex: 0, startTime: '14:30', endTime: '15:30' };
const festivalState = {
  currentFestival: { id: 'f1' },
  sets: [alpha, beta],
  days: [{ id: 'd0', festivalId: 'f1', date: '2026-06-15' }],
  stages: [],
  currentProfile: { picks: { a: 'must' } },
};

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: unknown) => unknown) => sel(festivalState),
}));
// The store the real useCrewPickAdd reads.
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: {
    getState: () => ({
      ...festivalState,
      savePick: (r: { festivalId: string; setId: string; priority: string }) => savePick(r.festivalId, r.setId, r.priority),
      removePick,
    }),
  },
  selectMyPicks: (s: typeof festivalState) => s.currentProfile.picks,
}));
vi.mock('@festie/shared/hooks', async () => ({
  useFestival: () => ({ getStageColor: () => '#fff', getStageName: () => 'Main' }),
  useCrewNudges: () => [{ set: beta, topPriority: 'want-to-see', backers: [], count: 1, breakdown: '' }],
  ...(await vi.importActual<typeof import('@festie/shared/hooks/useCrewPickAdd')>('@festie/shared/hooks/useCrewPickAdd')),
}));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toastUndo, toastError }) }));
vi.mock('./CrewOverlapAvatars', () => ({ default: () => null }));
vi.mock('../ui/StageBadge', () => ({ default: () => null }));

import CrewSuggestionStrip from './CrewSuggestionStrip';

beforeEach(() => {
  savePick.mockClear();
  removePick.mockClear();
  toastUndo.mockClear();
  toastError.mockClear();
});

describe('CrewSuggestionStrip Add', () => {
  it('toasts the clash with Undo, saves the pick, and Undo removes it', () => {
    render(<CrewSuggestionStrip />);
    fireEvent.click(screen.getByRole('button', { name: /^Add Beta to my picks/ }));
    expect(toastUndo).toHaveBeenCalledWith('Added Beta. Clashes with Alpha.', expect.any(Function));
    expect(savePick).toHaveBeenCalledWith('f1', 'b', 'want-to-see');
    (toastUndo.mock.calls[0] as unknown as [string, () => void])[1]();
    expect(removePick).toHaveBeenCalledWith('f1', 'b');
  });

  it('shows the error toast when the save is rejected', async () => {
    const err = new Error('nope');
    savePick.mockImplementationOnce(() => Promise.reject(err));
    render(<CrewSuggestionStrip />);
    fireEvent.click(screen.getByRole('button', { name: /^Add Beta to my picks/ }));
    await Promise.resolve();
    await Promise.resolve();
    expect(toastError).toHaveBeenCalledWith(err, "Couldn't add the pick. Try again.");
  });
});

describe('CrewSuggestionStrip dismissal', () => {
  it('hides a suggestion dismissed earlier in the session even when nudges arrive after mount', () => {
    sessionStorage.setItem('festie-crew-nudge:b', '1');
    const { container } = render(<CrewSuggestionStrip />);
    expect(container).toBeEmptyDOMElement();
    sessionStorage.clear();
  });

  it('keeps the Add button at the 44px touch target', () => {
    render(<CrewSuggestionStrip />);
    expect(screen.getByRole('button', { name: /^Add Beta to my picks/ }).className).toContain('min-h-11');
  });
});
