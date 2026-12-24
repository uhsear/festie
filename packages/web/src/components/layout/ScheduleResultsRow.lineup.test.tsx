// The results row with the real announced-lineup hook, which ScheduleResultsRow.test.tsx replaces.
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ScheduleResultsRow from './ScheduleResultsRow';

const store = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(store.state),
  selectMyInterests: () => undefined,
}));
vi.mock('@festie/shared/hooks', () => ({
  useViewAs: () => ({ target: null }),
  useFestival: () => ({ getFilteredSets: () => [] }),
}));
vi.mock('@festie/shared/hooks/useViewAs', () => ({ useViewAs: () => ({ target: null }), useViewAsTarget: () => null }));
vi.mock('../../hooks/useSetStatus', () => ({ useNow: () => Date.UTC(2026, 10, 1) }));
vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: '/cards' }) }));

const act = (id: string) => ({ id, artists: [{ name: id }], status: 'announced', dayDate: null, linkedSetIds: [] });

it.each([
  ['stage', { activeStages: ['s1'] }, '0 sets · 1 stage'],
  ['genre', { activeGenres: ['house'] }, '0 sets · 1 genre'],
])('never counts the acts of a names-only lineup under a %s filter it names', (_name, filter, summary) => {
  store.state = {
    currentFestival: { id: 'f1', lineup: [act('a'), act('b')] },
    days: [{ id: 'd1', date: '2026-11-20' }],
    sets: [],
    selectedDay: 0,
    stages: [{ id: 's1', name: 'Main' }, { id: 's2', name: 'Forest' }],
    activeStages: [],
    activeGenres: [],
    searchQuery: '',
    onlyMine: false,
    currentProfile: null,
    clearScheduleFilters: vi.fn(),
    ...filter,
  };
  render(<ScheduleResultsRow />);
  expect(screen.getByText(summary)).toBeInTheDocument();
});
