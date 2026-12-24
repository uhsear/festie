import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { MyDay } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import { useFestivalStore } from '@festie/shared/stores';
import MyDayList from './MyDayList';

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) =>
    sel({ currentFestival: { b2bSeparator: undefined } }),
  ),
}));

vi.mock('@festie/shared/hooks', () => ({
  useFestival: vi.fn(() => ({
    getStageName: (id: string) => (id === 'st1' ? 'Main Stage' : 'Sahara'),
    getStageColor: () => '#00e8d0',
  })),
}));

vi.mock('@festie/shared/utils', () => ({
  artistDisplayName: (set: { artist?: string }) => set.artist ?? 'Unknown',
  formatSetTimeRange: (set: { startTime?: string; endTime?: string }) => `${set.startTime}–${set.endTime}`,
  spokenSetTimeRange: (set: { startTime?: string; endTime?: string }) => `${set.startTime} to ${set.endTime}`,
  fmtDurationMinutes: (m: number) => `${m} min`,
  fmtZonedClock: () => '7:00 PM',
  resolveStageColor: (c: string | null | undefined, fallback: string) => c || fallback,
}));

vi.mock('../ui/StageBadge', () => ({
  default: ({ stageName }: { stageName: string }) => <span data-testid="stage-badge">{stageName}</span>,
}));

vi.mock('../ui/PriorityIcon', () => ({
  default: ({ filled }: { filled?: boolean }) => <span data-testid="priority-icon" data-filled={String(!!filled)} />,
  PRIORITY_COLOR: { must: 'red', 'want-to-see': 'teal', maybe: 'orange' },
}));

const setA = { id: 'a', artist: 'Fisher', stageId: 'st1', startTime: '21:00', endTime: '22:30' } as FestivalSet;
const setB = { id: 'b', artist: 'Chris Lake', stageId: 'st2', startTime: '22:00', endTime: '23:30' } as FestivalSet;
const setC = { id: 'c', artist: 'Four Tet', stageId: 'st1' } as FestivalSet;

const myDay: MyDay = {
  sections: [
    {
      part: 'evening',
      title: 'Evening',
      items: [
        { kind: 'meet', key: 'm1', meetingPointId: 'm1', label: 'Crew', location: 'Gate', startMs: 0 },
        { kind: 'gap', key: 'g1', minutes: 45, startMs: 0 },
      ],
    },
    {
      part: 'late-night',
      title: 'Late night',
      items: [
        {
          kind: 'set',
          key: 'a',
          set: setA,
          priority: 'must',
          startMs: 0,
          endMs: 1,
          walkFromPrev: null,
          clashLabel: 'Clashes with Chris Lake (30 min)',
        },
        {
          kind: 'set',
          key: 'b',
          set: setB,
          priority: 'maybe',
          startMs: 2,
          endMs: 3,
          walkFromPrev: { minutes: 6, fromStageId: 'st1' },
          clashLabel: null,
        },
      ],
    },
  ],
  unscheduled: [setC],
  pickCount: 3,
};

describe('MyDayList', () => {
  it('renders section titles, gap, walk, meet and clash chip', () => {
    render(<MyDayList myDay={myDay} onOpenSet={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Evening' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Late night' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Time not announced' })).toBeInTheDocument();
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    expect(screen.getByText('45 min free')).toBeInTheDocument();
    expect(screen.getByText('6 min walk from Main Stage')).toBeInTheDocument();
    expect(screen.getByText('Meet: Crew')).toBeInTheDocument();
    expect(screen.getByText('7:00 PM')).toBeInTheDocument();
    const clash = screen.getByText('Clashes with Chris Lake (30 min)');
    expect(clash).not.toHaveClass('truncate');
  });

  it('names the day in each part-of-day heading when a day label is given', () => {
    render(<MyDayList myDay={myDay} onOpenSet={vi.fn()} underDayHeading dayLabel="Friday" />);
    expect(screen.getByRole('heading', { name: 'Friday, Evening' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Friday, Late night' })).toBeInTheDocument();
  });

  it('draws every pick, timed or not, as a solid mark in its priority colour', () => {
    vi.mocked(useFestivalStore).mockImplementation(((sel: (s: Record<string, unknown>) => unknown) =>
      sel({ currentProfile: { picks: { c: 'want-to-see' } } })) as typeof useFestivalStore);
    render(<MyDayList myDay={myDay} onOpenSet={vi.fn()} />);
    const marks = screen.getAllByTestId('priority-icon');
    expect(marks.map((m) => m.dataset.filled)).toEqual(['true', 'true', 'true']);
    expect(marks.map((m) => m.parentElement?.style.color)).toEqual(['red', 'orange', 'teal']);
  });

  it('names a row with both times and hides the short form from screen readers', () => {
    render(<MyDayList myDay={myDay} onOpenSet={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Fisher, 21:00 to 22:30, Main Stage/ })).toBeInTheDocument();
    expect(screen.getByText('21:00–22:30')).toHaveAttribute('aria-hidden', 'true');
  });

  it('calls onOpenSet with the set when a row is clicked', () => {
    const onOpenSet = vi.fn();
    render(<MyDayList myDay={myDay} onOpenSet={onOpenSet} />);
    fireEvent.click(screen.getByRole('button', { name: /^Fisher/ }));
    expect(onOpenSet).toHaveBeenCalledWith(setA);
  });
});
