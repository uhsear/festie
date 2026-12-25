import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';

let mockStatus: { kind: string; label: string } | null = null;
let mockOffline = false;
let mockCachedAt: number | null = null;
vi.mock('@festie/shared/hooks', () => ({ useSaveStatus: () => mockStatus }));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: (sel: (s: { offlineMode: boolean }) => unknown) => sel({ offlineMode: mockOffline }),
}));
vi.mock('@festie/shared/stores/festivalDataStore', () => ({
  useFestivalDataStore: (sel: (s: { _festivalCachedAt: number | null }) => unknown) => sel({ _festivalCachedAt: mockCachedAt }),
}));

import ScheduleStatusLine from './ScheduleStatusLine';

describe('ScheduleStatusLine', () => {
  it.each([
    ['saved', 'Saved'],
    ['saving', 'Saving…'],
    ['syncing', 'Syncing…'],
    ['offline', 'Offline, will sync'],
    ['failed', 'Not saved'],
  ])('renders %s', (kind, label) => {
    mockStatus = { kind, label };
    mockCachedAt = null;
    render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByRole('status')).toHaveTextContent(label);
  });

  it.each([
    ['failed', 'text-text-danger'],
    ['offline', 'text-accent-amber'],
  ])('colours the %s state with %s', (kind, colour) => {
    mockStatus = { kind, label: kind };
    mockCachedAt = null;
    render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('save-status-chip')).toHaveClass(colour);
  });

  it('merges freshness and save state into one status line', () => {
    mockStatus = { kind: 'saved', label: 'Saved' };
    mockCachedAt = Date.now();
    mockOffline = false;
    render(<ScheduleStatusLine showFreshness />);
    const line = screen.getByTestId('schedule-status-line');
    expect(line).toHaveTextContent('Updated just now');
    expect(line).toHaveTextContent('Saved');
    // Only the save state is a live region: the minute-by-minute freshness text must not be announced.
    const live = screen.getAllByRole('status');
    expect(live).toHaveLength(1);
    expect(live[0]).toHaveTextContent('Saved');
    expect(live[0]).not.toHaveTextContent('Updated');
  });

  it('shows the offline age and the pending-sync state while offline', () => {
    mockStatus = { kind: 'offline', label: 'Offline, will sync' };
    mockCachedAt = Date.now();
    mockOffline = true;
    render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('schedule-status-line')).toHaveTextContent('<1m');
    expect(screen.getByTestId('schedule-status-line')).not.toHaveTextContent('Offline-ready');
    expect(screen.getByTestId('last-synced-badge')).toHaveAttribute('data-signal', 'offline');
    // Screen readers get the whole sentence as text, a mouse user gets it as the tooltip; the numeral is visual only.
    const sentence = within(screen.getByTestId('signal-age')).getByText('Updated just now');
    expect(sentence).toHaveClass('sr-only');
    expect(sentence.closest('[aria-hidden]')).toBeNull();
    expect(screen.getByText('<1m')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('last-synced-badge')).toHaveAttribute('title', 'Updated just now');
    expect(screen.getByRole('status')).toHaveTextContent('Offline, will sync');
    mockOffline = false;
  });

  it('glows only while live: live is filled with the glow, stale loses it and shows the age numeral', () => {
    mockStatus = null;
    mockOffline = false;
    mockCachedAt = Date.now();
    const { unmount } = render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('last-synced-badge')).toHaveAttribute('data-signal', 'live');
    expect(screen.getByTestId('last-synced-badge').querySelector('[data-signal]')?.className).toContain('shadow-[var(--shadow-glow-green)]');
    expect(screen.queryByTestId('signal-age')).not.toBeInTheDocument();
    unmount();

    mockCachedAt = Date.now() - 3 * 3_600_000;
    render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('last-synced-badge')).toHaveAttribute('data-signal', 'stale');
    expect(within(screen.getByTestId('signal-age')).getByText('3h')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('last-synced-badge').querySelector('[data-signal]')?.className).not.toContain('shadow-[var(--shadow-glow-green)]');
  });

  it('hides freshness off the schedule routes', () => {
    mockStatus = null;
    mockCachedAt = Date.now();
    render(<ScheduleStatusLine showFreshness={false} />);
    expect(screen.getByTestId('schedule-status-line')).not.toHaveTextContent('Updated');
  });

  it.each([
    ['saved', true],
    ['saving', true],
    ['syncing', true],
    ['offline', false],
    ['failed', false],
  ])('when compact, hides the %s word below md only if the state is quiet (%s)', (kind, hidden) => {
    mockStatus = { kind, label: kind };
    mockCachedAt = null;
    render(<ScheduleStatusLine showFreshness={false} compact />);
    expect(screen.getByRole('status')).toHaveTextContent(kind);
    expect(screen.getByText(kind).classList.contains('max-md:sr-only')).toBe(hidden);
  });

  it('keeps its fixed height when idle, so Saved appearing shifts nothing', () => {
    mockStatus = null;
    mockCachedAt = null;
    const idle = render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('schedule-status-line')).toHaveClass('h-6');
    expect(screen.getByTestId('schedule-status-line')).toHaveTextContent('');
    idle.unmount();
    mockStatus = { kind: 'saved', label: 'Saved' };
    render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('schedule-status-line')).toHaveClass('h-6');
  });

  it('takes no place in a phone row while it has nothing to show, with its live region still mounted', () => {
    mockStatus = null;
    mockCachedAt = Date.now();
    const idle = render(<ScheduleStatusLine showFreshness={false} />);
    expect(screen.getByTestId('schedule-status-line')).toHaveClass('max-sm:absolute');
    expect(screen.getByRole('status')).toBeInTheDocument();
    idle.unmount();
    const fresh = render(<ScheduleStatusLine showFreshness />);
    expect(screen.getByTestId('schedule-status-line')).not.toHaveClass('max-sm:absolute');
    fresh.unmount();
    mockStatus = { kind: 'saving', label: 'Saving…' };
    render(<ScheduleStatusLine showFreshness={false} />);
    expect(screen.getByTestId('schedule-status-line')).not.toHaveClass('max-sm:absolute');
  });

  describe('hidden tab', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('skips the tick while hidden and shows the right age as soon as the tab is visible', () => {
      mockStatus = null;
      mockOffline = false;
      mockCachedAt = Date.now();
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      render(<ScheduleStatusLine showFreshness />);
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByText('Updated just now')).toBeInTheDocument();

      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.getByText('Updated 10m ago')).toBeInTheDocument();
    });
  });
});
