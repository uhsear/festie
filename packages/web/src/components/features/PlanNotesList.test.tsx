import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { PlanListItem } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import PlanNotesList from './PlanNotesList';

vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: vi.fn((sel: (s: Record<string, unknown>) => unknown) =>
    sel({ currentFestival: { b2bSeparator: undefined } }),
  ),
}));

vi.mock('@festie/shared/hooks', () => ({
  useFestival: vi.fn(() => ({ getStageName: () => 'Main Stage', getStageColor: () => '#ff00aa' })),
}));

vi.mock('@festie/shared/utils', () => ({
  artistDisplayName: (set: { artist?: string }) => set.artist ?? 'Unknown',
  formatTime: (t: string) => t,
  reminderBeforeLabel: (m: number) => `${m} min before`,
  resolveStageColor: (c: string | undefined, fallback: string) => c ?? fallback,
}));

vi.mock('../ui/StageBadge', () => ({
  default: ({ stageName }: { stageName: string }) => <span data-testid="stage-badge">{stageName}</span>,
}));

const days = [
  { id: 'd1', festivalId: 'f1', date: '2026-06-10', label: 'Friday', createdAt: '', updatedAt: '' },
];
const setA = { id: 'a', artist: 'Fisher', stageId: 'st1', startTime: '21:00' } as FestivalSet;
const setB = { id: 'b', artist: 'Four Tet', stageId: 'st1' } as FestivalSet;
const items: PlanListItem[] = [
  { set: setA, dayIndex: 0, note: 'Bring water', reminderMinutes: 30, priority: 'must' },
  { set: setB, dayIndex: null, note: 'Second line', reminderMinutes: 10, priority: null },
];

describe('PlanNotesList', () => {
  it('renders day headings, the lead label and the stage line for reminders', () => {
    render(<PlanNotesList kind="reminders" items={items} days={days} onOpenSet={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Friday' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Unscheduled' })).toBeInTheDocument();
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    expect(screen.getByText('30 min before')).toBeInTheDocument();
    expect(screen.getByText('21:00')).toBeInTheDocument();
    expect(screen.getAllByTestId('stage-badge')[0]).toHaveTextContent('Main Stage');
    expect(screen.queryByText('Bring water')).toBeNull();
  });

  it('renders the note text for notes and opens the set on click', () => {
    const onOpenSet = vi.fn();
    render(<PlanNotesList kind="notes" items={items} days={days} onOpenSet={onOpenSet} />);
    const note = screen.getByText('Bring water');
    expect(note).toHaveClass('line-clamp-3');
    fireEvent.click(screen.getByRole('button', { name: /^Fisher, / }));
    expect(onOpenSet).toHaveBeenCalledWith(setA);
  });

  it('puts two or more days in panes, and keeps one day at the reading width', () => {
    const { container, rerender } = render(<PlanNotesList kind="notes" items={items} days={days} onOpenSet={vi.fn()} />);
    expect(container.firstElementChild).toHaveClass('page-panes');
    expect(container.firstElementChild!.children).toHaveLength(2);
    rerender(<PlanNotesList kind="notes" items={items.slice(0, 1)} days={days} onOpenSet={vi.fn()} />);
    expect(container.firstElementChild).not.toHaveClass('page-panes');
    expect(container.firstElementChild).toHaveClass('max-w-[600px]');
  });

  it('shows the right empty copy per kind', () => {
    const { rerender } = render(<PlanNotesList kind="reminders" items={[]} days={days} onOpenSet={vi.fn()} />);
    expect(screen.getByText('No reminders yet')).toBeInTheDocument();
    expect(screen.getByText('Open a set and use Remind me before it starts.')).toBeInTheDocument();
    rerender(<PlanNotesList kind="notes" items={[]} days={days} onOpenSet={vi.fn()} />);
    expect(screen.getByText('No notes yet')).toBeInTheDocument();
    expect(screen.getByText('Open a set and add a note. It shows here.')).toBeInTheDocument();
  });

  it.each(['reminders', 'notes'] as const)('tells a guest that %s need an account, and offers one', (kind) => {
    const onCreateAccount = vi.fn();
    render(<PlanNotesList kind={kind} items={[]} days={days} onOpenSet={vi.fn()} guest={{ body: 'Needs an account.', onCreateAccount }} />);
    expect(screen.getByText('Needs an account.')).toBeInTheDocument();
    expect(screen.queryByText(/^Open a set/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(onCreateAccount).toHaveBeenCalledOnce();
  });
});
