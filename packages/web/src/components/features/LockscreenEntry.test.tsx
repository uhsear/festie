import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const festivalState: Record<string, unknown> = {
  currentFestival: { id: 'f1', name: 'Bonnaroo' },
  currentProfile: { id: 'p1', picks: {} },
  sets: [{ id: 's1', artist: 'Artist s1', stageId: 'st1', dayIndex: 0, startTime: '20:00', endTime: '23:00' }],
  stages: [{ id: 'st1', name: 'Main', color: '#00e8d0' }],
  days: [
    { id: 'd0', label: 'Day 1', date: '2026-06-10' },
    { id: 'd1', label: 'Day 2', date: '2026-06-11' },
  ],
  selectedDay: 0,
};
vi.mock('@festie/shared/stores', () => ({
  useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(festivalState),
  selectMyPicks: (s: { currentProfile?: { picks?: unknown } }) => s.currentProfile?.picks ?? null,
  useCrewStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ activeCrew: null, crewOverlap: {} }),
  useAuthStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ user: null }),
}));

vi.mock('../../lib/shareImage', () => ({ captureAndShareImages: vi.fn() }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

import LockscreenEntry from './LockscreenEntry';

describe('LockscreenEntry', () => {
  // This case runs first: the chunk is not loaded yet, so the button must stand on its own.
  it('shows the schedule entry button before its dialog loads, and returns focus to it on close', async () => {
    const user = userEvent.setup();
    render(<LockscreenEntry />);
    const button = screen.getByRole('button', { name: 'Lock screen image' });
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    button.focus();
    // The first load of the real chunk can take over a second on a busy CI runner.
    expect(await screen.findByRole('dialog', { name: 'Lock screen image' }, { timeout: 10_000 })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button).toHaveFocus();
  }, 15_000);

  it('opens the lock-screen options on Full lineup from the schedule entry, even with no picks', async () => {
    render(<LockscreenEntry />);
    fireEvent.click(screen.getByRole('button', { name: 'Lock screen image' }));
    expect(await screen.findByRole('button', { name: 'Full lineup' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
  });
});
