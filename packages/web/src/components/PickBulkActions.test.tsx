import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import type { FestivalSet } from '@festie/shared/types';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const readOnly = vi.hoisted(() => ({ value: false }));
const ended = vi.hoisted(() => ({ value: false }));
const festivalState: Record<string, unknown> = {};
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) => sel(festivalState)),
}));

const add = vi.fn();
vi.mock('@festie/shared/hooks', () => ({
  useFestival: () => ({ getStageName: (id: string) => (id === 'st1' ? 'Main Stage' : 'Sahara') }),
  useBulkAddPicks: () => ({ busyKey: null, add }),
  useFestivalReadOnly: () => readOnly.value,
  useFestivalEnded: () => readOnly.value || ended.value,
}));

vi.mock('../hooks/useUndoNotifier', () => ({ useUndoNotifier: () => ({}) }));

import PickBulkActions from './PickBulkActions';

const makeSet = (id: string, stageId: string, dayIndex: number, genres: string[]): FestivalSet =>
  makeFestivalSet({
    id,
    festivalId: 'f1',
    stageId,
    dayIndex,
    artist: id,
    artists: [{ id: `a-${id}`, name: id, genres }],
    createdAt: '',
    updatedAt: '',
  });

describe('PickBulkActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readOnly.value = false;
    ended.value = false;
    Object.keys(festivalState).forEach((k) => delete festivalState[k]);
    Object.assign(festivalState, {
      sets: [makeSet('s1', 'st1', 0, ['House']), makeSet('s2', 'st1', 1, ['house']), makeSet('s3', 'st2', 1, [])],
      stages: [
        { id: 'st1', name: 'Main Stage' },
        { id: 'st2', name: 'Sahara' },
      ],
      days: [{ date: '2026-06-10' }, { date: '2026-06-11' }],
      selectedDay: 1,
    });
  });

  it('hides the panel for an archived festival', () => {
    readOnly.value = true;
    const { container } = render(<PickBulkActions />);
    expect(container.firstChild).toBeNull();
  });

  it('hides the panel for a festival that is over but not archived', () => {
    ended.value = true;
    const { container } = render(<PickBulkActions />);
    expect(container.firstChild).toBeNull();
  });

  it('says "all days" in the header', () => {
    render(<PickBulkActions />);
    expect(screen.getByText('Bulk add picks · all days')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Bulk add picks/ })).toBeInTheDocument();
  });

  it('groups sets from every day, whatever day is selected', () => {
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    expect(screen.getByRole('button', { name: 'Add all 2 sets on Main Stage, all days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add all 2 House sets, all days' })).toBeInTheDocument();
  });

  it('calls add with the group and the selected priority, with no "(selected)" text', () => {
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Want to See' }));
    expect(document.body.textContent).not.toMatch(/\(selected\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Add all 2 sets on Main Stage, all days' }));
    expect(add).toHaveBeenCalledWith(
      { key: 'stage-st1', label: 'Main Stage', setIds: ['s1', 's2'] },
      'want-to-see',
    );
  });

  it('keeps the "Add as" label outside the radiogroup', () => {
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    expect(screen.getByRole('radiogroup').contains(screen.getByText('Add as'))).toBe(false);
  });

  it('shows Spotify attribution under By genre only when Spotify content is shown', () => {
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    expect(screen.queryByTestId('spotify-attribution')).not.toBeInTheDocument();
    cleanup();
    festivalState.sets = [
      makeFestivalSet({
        id: 's1', festivalId: 'f1', stageId: 'st1', dayIndex: 0, artist: 's1', createdAt: '', updatedAt: '',
        artists: [{ id: 'a1', name: 's1', genres: ['House'], links: { spotify: 'https://open.spotify.com/artist/abc123' } }],
      }),
      makeSet('s2', 'st1', 1, ['House']),
    ];
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    expect(screen.getByTestId('spotify-attribution')).toBeInTheDocument();
  });

  it('caps genres at 12 behind a Show all genres toggle', () => {
    festivalState.sets = Array.from({ length: 30 }, (_, i) =>
      makeSet(`g${i}`, 'st1', 0, [`Genre ${String(Math.floor(i / 2)).padStart(2, '0')}`]),
    );
    render(<PickBulkActions />);
    fireEvent.click(screen.getByRole('button', { name: /^Bulk add picks/ }));
    const genreButtons = () => screen.getAllByRole('button', { name: /^Add all 2 Genre/ });
    expect(genreButtons()).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Show all genres' }));
    expect(genreButtons()).toHaveLength(15);
    expect(screen.getByRole('button', { name: 'Show fewer genres' })).toBeInTheDocument();
  });
});
