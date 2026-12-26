import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import OfflineStatusChip from './OfflineStatusChip';

const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  festivalId: 'f1' as string | null,
  days: [] as { date: string }[],
  hook: { summary: { overall: 'none', hasDownloaded: false, lastSyncedAt: null as number | null, hidden: false }, isDownloading: false, hasMap: false },
  download: vi.fn(),
  offlineMode: false,
}));
vi.mock('@festie/shared/stores/uiStore', () => ({
  useUIStore: (sel: (s: unknown) => unknown) => sel({ offlineMode: h.offlineMode }),
}));

vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: h.user }),
}));
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: (sel: (s: unknown) => unknown) =>
    sel({ currentFestival: h.festivalId ? { id: h.festivalId, timeZone: 'UTC' } : null, days: h.days }),
}));
vi.mock('../../hooks/useOfflineDownload', () => ({
  useOfflineDownload: () => ({ ...h.hook, download: h.download }),
}));

function setHook(overall: string, extra: Record<string, unknown> = {}) {
  h.hook = {
    summary: { overall, hasDownloaded: overall !== 'none', lastSyncedAt: Date.now(), hidden: false, ...extra },
    isDownloading: overall === 'syncing',
    hasMap: true,
  };
}

describe('OfflineStatusChip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.user = { id: 'u1' };
    h.festivalId = 'f1';
    h.days = [];
    h.offlineMode = false;
    setHook('none');
  });

  it('shows the day-before banner on the home from 18:00 festival time until the pack is ready', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    h.days = [{ date: '2026-11-10' }];
    h.hook.hasMap = false;
    vi.setSystemTime(Date.UTC(2026, 10, 9, 17, 59));
    const before = render(<OfflineStatusChip remind />);
    expect(before.queryByText(/on wifi so it works without signal/)).toBeNull();
    before.unmount();
    vi.setSystemTime(Date.UTC(2026, 10, 9, 18, 0));
    const at = render(<OfflineStatusChip remind />);
    expect(at.getByText('Download the lineup on wifi so it works without signal.')).toBeInTheDocument();
    // One neutral row: the text and its button share a container, and nothing is amber.
    const row = at.getByText('Download the lineup on wifi so it works without signal.').parentElement!;
    expect(within(row).getByRole('button')).toBeInTheDocument();
    expect(row.className).not.toMatch(/amber/);
    at.unmount();
    h.hook.hasMap = true;
    const withMap = render(<OfflineStatusChip remind />);
    expect(withMap.getByText('Download the map and lineup on wifi so it works without signal.')).toBeInTheDocument();
    withMap.unmount();
    h.hook.hasMap = false;
    const noRemind = render(<OfflineStatusChip />);
    expect(noRemind.queryByText(/on wifi so it works without signal/)).toBeNull();
    noRemind.unmount();
    setHook('ready');
    const ready = render(<OfflineStatusChip remind />);
    expect(ready.queryByText(/on wifi so it works without signal/)).toBeNull();
    vi.useRealTimers();
  });

  it('compact: keeps the reminder sentence for screen readers but shows only the button below sm', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    h.days = [{ date: '2026-11-10' }];
    h.hook.hasMap = false;
    vi.setSystemTime(Date.UTC(2026, 10, 9, 18, 0));
    const { getByText } = render(<OfflineStatusChip remind compact />);
    const sentence = getByText('Download the lineup on wifi so it works without signal.');
    expect(sentence.className).toContain('max-sm:sr-only');
    // The box styling starts at sm, so a narrower screen gets a bare button that fits beside other chips.
    expect(sentence.parentElement!.className).not.toMatch(/(^|\s)(border|bg-bg-secondary|px-3)(\s|$)/);
    vi.useRealTimers();
  });

  it('standing alone, the reminder sentence stays visible on a phone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    h.days = [{ date: '2026-11-10' }];
    h.hook.hasMap = false;
    vi.setSystemTime(Date.UTC(2026, 10, 9, 18, 0));
    const { getByText } = render(<OfflineStatusChip remind />);
    const sentence = getByText('Download the lineup on wifi so it works without signal.');
    expect(sentence.className).not.toContain('sr-only');
    expect(sentence.parentElement!.className).toMatch(/(^|\s)border(\s|$)/);
    vi.useRealTimers();
  });

  it('renders nothing for a guest, with no festival, or when hidden', () => {
    h.user = null;
    const a = render(<OfflineStatusChip />);
    expect(a.container).toBeEmptyDOMElement();
    h.user = { id: 'u1' };
    h.festivalId = null;
    const b = render(<OfflineStatusChip />);
    expect(b.container).toBeEmptyDOMElement();
    h.festivalId = 'f1';
    setHook('none', { hidden: true });
    const c = render(<OfflineStatusChip />);
    expect(c.container).toBeEmptyDOMElement();
  });

  it('starts the download from a Download for offline button', () => {
    render(<OfflineStatusChip />);
    fireEvent.click(screen.getByRole('button', { name: 'Download for offline' }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('offers to save the schedule, not a download, when the festival has no map', () => {
    h.hook.hasMap = false;
    render(<OfflineStatusChip />);
    fireEvent.click(screen.getByRole('button', { name: 'Save schedule offline' }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('shows a neutral download button when steps are only unsaved', () => {
    setHook('partial', { hasError: false, savedCount: 2, totalCount: 5 });
    render(<OfflineStatusChip />);
    fireEvent.click(screen.getByRole('button', { name: 'Download for offline, 2 of 5 saved' }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('shows a retry button when a step failed', () => {
    setHook('partial', { hasError: true });
    render(<OfflineStatusChip />);
    fireEvent.click(screen.getByRole('button', { name: 'Offline download incomplete · Try again' }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('disables the button and sets aria-busy while syncing', () => {
    setHook('syncing');
    render(<OfflineStatusChip />);
    const btn = screen.getByRole('button', { name: 'Downloading for offline…' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
  });

  it('shows a non-interactive pill when ready, outside any live region', () => {
    setHook('ready');
    render(<OfflineStatusChip />);
    expect(screen.getByText(/Available offline, saved/)).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offline: the retry button says Connect to download and is disabled', () => {
    setHook('partial', { hasError: true });
    h.offlineMode = true;
    render(<OfflineStatusChip />);
    expect(screen.getByRole('button', { name: 'Connect to download' })).toBeDisabled();
  });

  it('keeps the grey ground of a disabled button away, offline and during a download', () => {
    h.offlineMode = true;
    const { rerender } = render(<OfflineStatusChip />);
    expect(screen.getByRole('button', { name: 'Connect to download' })).toHaveClass('disabled:bg-transparent!');
    h.offlineMode = false;
    setHook('syncing');
    rerender(<OfflineStatusChip className="busy" />);
    expect(screen.getByRole('button', { name: 'Downloading for offline…' })).toHaveClass('disabled:bg-transparent!');
  });

  it('marks a failed download with the danger alert icon, online and offline, and no other state', () => {
    const icon = () => screen.getByRole('button').querySelector('svg')!;
    setHook('partial', { hasError: true });
    const { rerender } = render(<OfflineStatusChip />);
    expect(icon()).toHaveClass('text-text-danger');
    h.offlineMode = true;
    rerender(<OfflineStatusChip className="offline" />);
    expect(screen.getByRole('button', { name: 'Connect to download' })).toBeInTheDocument();
    expect(icon()).toHaveClass('text-text-danger');
    h.offlineMode = false;
    setHook('partial', { hasError: false, savedCount: 2, totalCount: 5 });
    rerender(<OfflineStatusChip />);
    expect(icon()).not.toHaveClass('text-text-danger');
  });

  describe('hidden tab', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('skips the tick while hidden and shows the right age as soon as the tab is visible', () => {
      setHook('ready');
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      render(<OfflineStatusChip />);
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByText(/Available offline, saved just now/)).toBeInTheDocument();

      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.getByText(/Available offline, saved 10m ago/)).toBeInTheDocument();
    });
  });
});
