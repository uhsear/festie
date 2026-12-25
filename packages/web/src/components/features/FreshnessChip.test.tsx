import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import FreshnessChip from './FreshnessChip';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';

vi.mock('@festie/shared/stores/uiStore', () => {
  const state = { offlineMode: false, pendingSync: 0 };
  return { useUIStore: vi.fn((sel: (s: typeof state) => unknown) => sel(state)) };
});
vi.mock('@festie/shared/stores/crewStore', () => {
  const state = { _cachedAt: null as number | null };
  return { useCrewStore: vi.fn((sel: (s: typeof state) => unknown) => sel(state)) };
});
vi.mock('@festie/shared/stores/festivalDataStore', () => {
  const state = { _festivalCachedAt: null as number | null };
  return { useFestivalDataStore: vi.fn((sel: (s: typeof state) => unknown) => sel(state)) };
});

function setUI(state: { offlineMode?: boolean; pendingSync?: number }) {
  const full = { offlineMode: false, pendingSync: 0, ...state };
  vi.mocked(useUIStore).mockImplementation(((sel: (s: typeof full) => unknown) => sel(full)) as never);
}
function setCrewCachedAt(_cachedAt: number | null) {
  const full = { _cachedAt };
  vi.mocked(useCrewStore).mockImplementation(((sel: (s: typeof full) => unknown) => sel(full)) as never);
}
function setFestivalCachedAt(_festivalCachedAt: number | null) {
  const full = { _festivalCachedAt };
  vi.mocked(useFestivalDataStore).mockImplementation(((sel: (s: typeof full) => unknown) => sel(full)) as never);
}

describe('FreshnessChip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUI({});
    setCrewCachedAt(null);
    setFestivalCachedAt(null);
  });

  it('keeps the minute-by-minute label out of a live region, but announces the queued count', () => {
    setUI({ pendingSync: 2 });
    setCrewCachedAt(Date.now() - 5 * 60_000);
    render(<FreshnessChip surface="crew" />);
    const live = screen.getByRole('status');
    expect(live).toHaveTextContent('2 queued');
    expect(live).not.toHaveTextContent(/Updated/);
  });

  it('adds a screen-reader cue for stale data and a 10px dot, and no aria-label on the queued badge', () => {
    setUI({ pendingSync: 1 });
    setCrewCachedAt(Date.now() - 3 * 24 * 3_600_000);
    const { container } = render(<FreshnessChip surface="crew" />);
    expect(screen.getByText(', may be out of date')).toHaveClass('sr-only');
    expect(container.querySelector('[data-signal]')).toHaveClass('w-2.5', 'h-2.5');
    expect(screen.getByText('1 queued')).not.toHaveAttribute('aria-label');
  });

  it('renders nothing when the surface has never been cached', () => {
    setCrewCachedAt(null);
    const { container } = render(<FreshnessChip surface="crew" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders "Updated N ago" when online with a crew cache timestamp', () => {
    setCrewCachedAt(Date.now() - 5 * 60_000); // 5 minutes ago
    render(<FreshnessChip surface="crew" />);
    expect(screen.getByText(/Updated 5m ago/)).toBeInTheDocument();
    expect(screen.queryByText(/offline data/)).not.toBeInTheDocument();
  });

  it('renders the offline-data label when offlineMode is set', () => {
    setUI({ offlineMode: true });
    setCrewCachedAt(Date.now() - 2 * 60_000);
    render(<FreshnessChip surface="crew" />);
    expect(screen.getByText(/Showing offline data · updated 2m ago/)).toBeInTheDocument();
  });

  it('shows a "N queued" badge driven by pendingSync', () => {
    setUI({ pendingSync: 3 });
    setCrewCachedAt(Date.now());
    render(<FreshnessChip surface="crew" />);
    expect(screen.getByText('3 queued')).toBeInTheDocument();
  });

  it('hides the queued badge when nothing is pending', () => {
    setUI({ pendingSync: 0 });
    setCrewCachedAt(Date.now());
    render(<FreshnessChip surface="crew" />);
    expect(screen.queryByText(/queued/)).not.toBeInTheDocument();
  });

  it('reads festivalDataStore._festivalCachedAt for the schedule surface', () => {
    setCrewCachedAt(null);
    setFestivalCachedAt(Date.now() - 60 * 60_000); // 1 hour ago
    render(<FreshnessChip surface="schedule" />);
    expect(screen.getByText(/Updated 1h ago/)).toBeInTheDocument();
  });

  it.each([
    [0, false, 'live', true],
    [20 * 60_000, false, 'aging', false],
    [3 * 3_600_000, false, 'stale', false],
    [0, true, 'offline', false],
  ])('age %i ms offline=%s is %s and glows=%s', (age, offline, state, glows) => {
    setUI({ offlineMode: offline });
    setCrewCachedAt(Date.now() - age);
    const { container } = render(<FreshnessChip surface="crew" />);
    const dot = container.querySelector(`[data-signal="${state}"]`);
    expect(dot).not.toBeNull();
    expect(dot?.className.includes('shadow-[var(--shadow-glow-green)]')).toBe(glows);
  });

  describe('hidden tab', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('skips the tick while hidden and shows the right age as soon as the tab is visible', () => {
      setCrewCachedAt(Date.now());
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      render(<FreshnessChip surface="crew" />);
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByText(/Updated just now/)).toBeInTheDocument();

      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.getByText(/Updated 10m ago/)).toBeInTheDocument();
    });
  });
});
