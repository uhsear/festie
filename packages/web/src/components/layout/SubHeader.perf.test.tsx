import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { Profile } from '@festie/shared/types';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';

// Render-count guard for the sub-header: it needs two facts about the profile, not the profile. Real stores run.

// The picker is not memoised here, so it renders exactly when the sub-header does.
const subHeader = vi.hoisted(() => ({ renders: 0 }));
vi.mock('./FestivalPicker', () => ({
  default: function FestivalPickerMock() {
    subHeader.renders += 1;
    return null;
  },
}));
vi.mock('./ScheduleViewSwitcher', () => ({ default: () => null, isSchedulePath: () => true }));
vi.mock('./ScheduleResultsRow', () => ({ default: () => null }));
vi.mock('../features/ScheduleStatusLine', () => ({ default: () => null }));
vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: '/cards' }) }));

import SubHeader from './SubHeader';
import { getStageBadgeStyle } from '../ui/StageBadge';

const profile = (fields: Partial<Profile>) =>
  ({ id: 'me', userId: 'u1', festivalId: 'f1', picks: {}, notes: {}, interests: {}, ...fields }) as Profile;
const write = (fields: Partial<Profile>) => act(() => useFestivalStore.setState({ currentProfile: profile(fields) }));

describe('SubHeader perf: render counts', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u1' } } as never);
    useFestivalStore.setState({
      currentFestivalId: 'f1',
      currentFestival: { id: 'f1', name: 'Fest' },
      currentProfile: profile({}),
      sets: [],
      days: [{ id: 'd1', date: '2030-06-01', label: 'Sat' }],
      stages: [
        { id: 'st1', name: 'Main', color: '#ff3366' },
        { id: 'st2', name: 'Forest' },
      ],
      activeStages: [],
      selectedDay: 0,
      onlyMine: false,
      festivalsLoaded: true,
    } as never);
  });

  it('renders once for the first pick, to show My picks, and not for the picks and notes after it', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    expect(screen.queryByRole('button', { name: 'Show only my picks' })).not.toBeInTheDocument();
    subHeader.renders = 0;
    write({ picks: { s1: 'must' } });
    expect(screen.getByRole('button', { name: 'Show only my picks' })).toBeInTheDocument();
    expect(subHeader.renders).toBe(1);
    write({ picks: { s1: 'must', s2: 'maybe' } });
    write({ picks: { s1: 'must', s2: 'maybe' }, notes: { s1: 'front row' } });
    expect(subHeader.renders).toBe(1);
  });

  it('does not render for a pick while My picks is on', () => {
    act(() => useFestivalStore.setState({ onlyMine: true, currentProfile: profile({ picks: { s1: 'must' } }) }));
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    subHeader.renders = 0;
    write({ picks: { s1: 'must', s2: 'maybe' } });
    expect(subHeader.renders).toBe(0);
  });

  it('paints a stage chip in its stage colour, and in the muted text colour when the stage has none', () => {
    render(<SubHeader dayOnly={false} festivalOnly={false} />);
    const chip = (color: string) => ({ background: getStageBadgeStyle(color, 'chip', false).background });
    expect(screen.getByRole('button', { name: 'Main' })).toHaveStyle(chip('#ff3366'));
    expect(screen.getByRole('button', { name: 'Forest' })).toHaveStyle(chip('var(--color-text-muted)'));
  });
});
