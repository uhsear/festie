import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ClashPrompt from './ClashPrompt';
import type { FestivalSet } from '@festie/shared/types';

function makeSet(overrides: Partial<FestivalSet> = {}): FestivalSet {
  return makeFestivalSet({ artist: 'Test Artist', startTime: '20:00', endTime: '21:00', ...overrides });
}

describe('ClashPrompt', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  const current = makeSet({ id: 'current', artist: 'Headliner', startTime: '20:00', endTime: '21:00' });

  it('renders nothing when there are no conflicts', () => {
    const { container } = render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[]} onClear={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('names both acts and the overlap start time', () => {
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={vi.fn()} />);
    // Anchors on the later start (20:30 -> 8:30 PM).
    expect(screen.getByText(/2 sets at 8:30 PM: keep one/)).toBeInTheDocument();
    expect(screen.getByText(/Headliner and DJ Snake overlap/)).toBeInTheDocument();
  });

  it('clears the OTHER set when keeping the current set', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={onClear} />);
    await user.click(screen.getByLabelText('Keep Headliner, clear DJ Snake'));
    expect(onClear).toHaveBeenCalledWith('c1', 'DJ Snake');
  });

  it('clears the CURRENT set when keeping the other set', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={onClear} />);
    await user.click(screen.getByLabelText('Keep DJ Snake, clear Headliner'));
    expect(onClear).toHaveBeenCalledWith('current', 'Headliner');
  });

  it('disables Keep X and Keep Y in a read-only festival but keeps Keep both live', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={onClear} readOnly />);
    const keepCurrent = screen.getByLabelText('Keep Headliner, clear DJ Snake');
    const keepOther = screen.getByLabelText('Keep DJ Snake, clear Headliner');
    expect(keepCurrent).toBeDisabled();
    expect(keepOther).toBeDisabled();
    await user.click(keepCurrent);
    await user.click(keepOther);
    expect(onClear).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Keep both acts')).toBeEnabled();
  });

  it('dismisses the pair after a choice so it does not re-nag (one-shot)', async () => {
    const user = userEvent.setup();
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={vi.fn()} />);
    await user.click(screen.getByLabelText('Keep both acts'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Clashes with DJ Snake')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/conflict/i);
  });

  it('does not re-show a pair already dismissed this session on remount', () => {
    const conflict = makeSet({ id: 'c1', artist: 'DJ Snake', startTime: '20:30', endTime: '21:30' });
    // Seed the session-dismissed marker for the pair key (prefix + sorted ids).
    sessionStorage.setItem(`festie-clash:${['c1', 'current'].sort().join(':')}`, '1');
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={[conflict]} onClear={vi.fn()} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Clashes with DJ Snake')).toBeInTheDocument();
  });

  it('renders one prompt per conflicting pair', () => {
    const conflicts = [
      makeSet({ id: 'c1', artist: 'Artist A', startTime: '20:15', endTime: '21:00' }),
      makeSet({ id: 'c2', artist: 'Artist B', startTime: '20:45', endTime: '21:30' }),
    ];
    render(<ClashPrompt nowMs={0} currentSet={current} conflicts={conflicts} onClear={vi.fn()} />);
    expect(screen.getByLabelText('Keep Headliner, clear Artist A')).toBeInTheDocument();
    expect(screen.getByLabelText('Keep Headliner, clear Artist B')).toBeInTheDocument();
  });

  it('shows a leave-at plan when festival days are given, and none without', () => {
    const days = [{ id: 'd0', festivalId: 'fest-1', date: '2026-05-01', createdAt: '', updatedAt: '' }];
    const a = makeSet({ id: 'a', artist: 'Headliner', dayIndex: 0, startTime: '21:00', endTime: '22:30' });
    const b = makeSet({ id: 'b', artist: 'DJ Snake', dayIndex: 0, startTime: '21:30', endTime: '23:00' });
    const { rerender } = render(<ClashPrompt nowMs={0} currentSet={a} conflicts={[b]} onClear={vi.fn()} />);
    expect(screen.queryByText(/Stay at/)).toBeNull();
    rerender(<ClashPrompt nowMs={0} currentSet={a} conflicts={[b]} days={days} timeZone="America/Chicago" onClear={vi.fn()} />);
    expect(screen.getByText(/Stay at Headliner until 10:30 PM, head over, catch the last 30 min of DJ Snake\./))
      .toBeInTheDocument();
  });

  it('names the time that Picks names: leave in time for the start of the higher pick', () => {
    const days = [{ id: 'd0', festivalId: 'fest-1', date: '2026-05-01', createdAt: '', updatedAt: '' }];
    // 0.0036 degrees of latitude is about 400 m: a 6 minute walk.
    const stages = [{ id: 's1', latitude: 40, longitude: -74 }, { id: 's2', latitude: 40.0036, longitude: -74 }];
    const a = makeSet({ id: 'a', artist: 'Headliner', dayIndex: 0, stageId: 's1', startTime: '21:00', endTime: '22:30' });
    const b = makeSet({ id: 'b', artist: 'DJ Snake', dayIndex: 0, stageId: 's2', startTime: '21:30', endTime: '23:00' });
    const line = 'Stay at Headliner until 9:24 PM, walk about 6 min, catch the last 1 h 30 min of DJ Snake.';
    for (const [open, other] of [[a, b], [b, a]] as const) {
      const { unmount } = render(
        <ClashPrompt nowMs={0} currentSet={open} conflicts={[other]} days={days} stages={stages} timeZone="America/Chicago"
          getPriority={(id) => (id === 'b' ? 'must' : 'want-to-see')} onClear={vi.fn()} />,
      );
      expect(screen.getByText(line)).toBeInTheDocument();
      unmount();
    }
  });

  it('plans for a higher pick inside a long set, and says so when a long overlap has no plan', () => {
    const days = [{ id: 'd0', festivalId: 'fest-1', date: '2026-05-01', createdAt: '', updatedAt: '' }];
    const a = makeSet({ id: 'a', artist: 'Headliner', dayIndex: 0, startTime: '21:00', endTime: '23:00' });
    const b = makeSet({ id: 'b', artist: 'DJ Snake', dayIndex: 0, startTime: '22:00', endTime: '23:00' });
    const prompt = (must: string) => (
      <ClashPrompt nowMs={0} currentSet={a} conflicts={[b]} days={days} timeZone="America/Chicago"
        getPriority={(id) => (id === must ? 'must' : 'want-to-see')} onClear={vi.fn()} />
    );
    const { rerender } = render(prompt('b'));
    expect(screen.getByText('Stay at Headliner until 10:00 PM, head over, catch the last 1 h of DJ Snake.')).toBeInTheDocument();
    rerender(prompt('a'));
    expect(screen.getByText('You cannot see enough of both. Keep one.')).toBeInTheDocument();
  });

  describe('as time passes', () => {
    const days = [{ id: 'd0', festivalId: 'fest-1', date: '2026-05-01', createdAt: '', updatedAt: '' }];
    const a = makeSet({ id: 'a', artist: 'Headliner', dayIndex: 0, startTime: '21:00', endTime: '22:55' });
    const b = makeSet({ id: 'b', artist: 'DJ Snake', dayIndex: 0, startTime: '21:30', endTime: '23:00' });
    // Chicago is UTC-5 in May. DJ Snake is the higher pick, so the plan is to leave at 9:30 PM.
    const at = (h: number, m: number) => Date.UTC(2026, 4, 1, h + 5, m);
    const prompt = (nowMs: number, open = a, other = b) => (
      <ClashPrompt currentSet={open} conflicts={[other]} days={days} timeZone="America/Chicago" nowMs={nowMs}
        getPriority={(id) => (id === 'b' ? 'must' : 'want-to-see')} onClear={vi.fn()} />
    );

    it('never shows a leaving time that has passed: it says leave now, then no plan, and Keep stays', () => {
      const { rerender } = render(prompt(at(21, 29)));
      expect(screen.getByText(/Stay at Headliner until 9:30 PM/)).toBeInTheDocument();
      rerender(prompt(at(22, 12)));
      expect(screen.queryByText(/until 9:30 PM/)).toBeNull();
      expect(screen.getByText('Leave now and you catch the last 48 min of DJ Snake.')).toBeInTheDocument();
      rerender(prompt(at(22, 52)));
      expect(screen.queryByText(/Stay at|Leave now/)).toBeNull();
      expect(screen.getAllByRole('button', { name: /^Keep / })).toHaveLength(3);
    });

    it('speaks the clash once: a tick of the clock changes the plan line, and nothing in a live region', () => {
      const spoken = () =>
        [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')].map((el) => el.textContent);
      const { rerender } = render(prompt(at(21, 29)));
      const first = spoken();
      expect(first).toEqual([expect.stringMatching(/keep one.*Headliner and DJ Snake overlap/)]);
      // Before the leaving time, after it, one minute on, and once there is no plan left.
      for (const [minute, line] of [[12, 'last 48 min'], [13, 'last 47 min'], [52, null]] as const) {
        rerender(prompt(at(22, minute)));
        if (line) expect(screen.getByText(new RegExp(line))).toBeInTheDocument();
        else expect(screen.queryByText(/Leave now/)).toBeNull();
        expect(spoken()).toEqual(first);
      }
    });

    it('asks nothing once one of the two sets has ended, whichever is open', () => {
      const { container, rerender } = render(prompt(at(22, 54), b, a));
      expect(screen.getByText(/keep one/)).toBeInTheDocument();
      rerender(prompt(at(22, 55), b, a));
      expect(container.firstChild).toBeNull();
      rerender(prompt(at(22, 55)));
      expect(container.firstChild).toBeNull();
    });
  });
});
