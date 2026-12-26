import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import OfflineReadinessCard from './OfflineReadinessCard';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { buildOfflineSteps, summarizeOffline } from '@festie/shared/utils';
import type { FestivalPhase } from '@festie/shared/utils';

const h = vi.hoisted(() => ({
  state: null as unknown as Record<string, unknown>,
  download: vi.fn(),
  removeMap: vi.fn(),
}));

vi.mock('../../hooks/useOfflineDownload', () => ({
  useOfflineDownload: () => ({ ...h.state, download: h.download }),
}));

type Sec = { status: 'idle' | 'syncing' | 'ready' | 'error'; syncedAt: number | null };
const idle: Sec = { status: 'idle', syncedAt: null };
const ready: Sec = { status: 'ready', syncedAt: Date.now() };

function setState(
  sections: Partial<Record<'schedule' | 'picks' | 'crew' | 'weather' | 'art', Sec>>,
  opts: { map?: Sec | null; mapMessage?: string | null; phase?: FestivalPhase | null; mapBytes?: number | null; mapProgress?: number | null } = {},
) {
  const full = { schedule: idle, picks: idle, crew: idle, weather: idle, art: idle, ...sections };
  const steps = buildOfflineSteps(full, { hasCrew: true, map: opts.map ?? null });
  h.state = {
    mapProgress: opts.mapProgress ?? null,
    mapMessage: opts.mapMessage ?? null,
    mapReady: opts.map?.status === 'ready',
    removeMap: h.removeMap,
    steps,
    summary: summarizeOffline(steps, opts.phase ?? 'pre'),
    isDownloading: steps.some((s) => s.section.status === 'syncing'),
    mapBytes: opts.mapBytes ?? null,
    hasMap: !!opts.map,
  };
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Show offline download details' }));

describe('OfflineReadinessCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setState({});
  });

  it('is one collapsed line by default with a Download button', () => {
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.getByText('Not saved for offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show offline download details' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Weather')).not.toBeInTheDocument();
  });

  it('names the festival only where the page asks for it', () => {
    const { rerender } = render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.queryByText('Demo Fest')).not.toBeInTheDocument();
    rerender(<OfflineReadinessCard festivalId="fest-1" festivalName="Demo Fest" />);
    expect(screen.getByText('Demo Fest')).toBeInTheDocument();
  });

  it('opens from the whole title row, with Download above that area', () => {
    render(<OfflineReadinessCard festivalId="fest-1" />);
    // jsdom has no layout, so this checks the classes that stretch the chevron button over its row.
    const toggle = screen.getByRole('button', { name: 'Show offline download details' });
    expect(toggle).toHaveClass('after:absolute', 'after:inset-0');
    expect(toggle.className).not.toMatch(/(^| )relative( |$)/);
    expect(toggle.parentElement).toHaveClass('relative');
    expect(toggle.parentElement).toContainElement(screen.getByText('Not saved for offline'));
    expect(screen.getByRole('button', { name: 'Download' })).toHaveClass('relative', 'z-10');
  });

  it('opens the checklist with the no-map description and Not saved rows', () => {
    render(<OfflineReadinessCard festivalId="fest-1" />);
    open();
    expect(screen.getByText(/The map needs signal at this festival\./)).toBeInTheDocument();
    expect(screen.getAllByText('Not saved').length).toBeGreaterThan(0);
    const list = screen.getByRole('list', { name: 'Offline readiness checklist' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });

  it('shows the map row and size when the festival has a map', () => {
    setState({}, { map: { status: 'error', syncedAt: 1 }, mapBytes: 4_200_000 });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    open();
    expect(screen.getByText('Offline map')).toBeInTheDocument();
    expect(screen.getByText(/festival map so they work with no signal\. The map is 4 MB\./)).toBeInTheDocument();
  });

  it('says why the map was not saved without opening the details', () => {
    const message = 'Not enough free space to save the map (needs 5 MB, 1 MB free). Free up some space and try again.';
    setState({}, { map: { status: 'error', syncedAt: 1 }, mapMessage: message, mapBytes: 4_200_000 });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it('reads Available offline and Update when everything is ready', () => {
    setState({ schedule: ready, picks: ready, crew: ready, weather: ready, art: ready });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.getByText(/Available offline · saved/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
  });

  it('shows a Try again action for a partial download and retries from a failed row', () => {
    setState({ schedule: ready, picks: ready, crew: ready, art: ready, weather: { status: 'error', syncedAt: null } });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    open();
    fireEvent.click(screen.getByRole('button', { name: /try again weather/i }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('disables the action and asks for a connection while offline', () => {
    useUIStore.setState({ offlineMode: true });
    try {
      render(<OfflineReadinessCard festivalId="fest-1" />);
      expect(screen.getByRole('button', { name: 'Connect to download' })).toBeDisabled();
    } finally {
      useUIStore.setState({ offlineMode: false });
    }
  });

  it('hides the per-step Try again buttons while offline', () => {
    setState({ schedule: ready, picks: ready, crew: ready, art: ready, weather: { status: 'error', syncedAt: null } });
    useUIStore.setState({ offlineMode: true });
    try {
      render(<OfflineReadinessCard festivalId="fest-1" />);
      open();
      expect(screen.queryByRole('button', { name: /try again weather/i })).toBeNull();
    } finally {
      useUIStore.setState({ offlineMode: false });
    }
  });

  it('calls download from the action button', () => {
    render(<OfflineReadinessCard festivalId="fest-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(h.download).toHaveBeenCalledTimes(1);
  });

  it('disables the action and sets aria-busy while syncing', () => {
    setState({ schedule: { status: 'syncing', syncedAt: null } });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    const btn = screen.getByRole('button', { name: 'Downloading…' });
    // aria-disabled, not disabled: the pressed button keeps the keyboard focus.
    expect(btn).toBeEnabled();
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(btn);
    expect(h.download).not.toHaveBeenCalled();
  });

  it('renders nothing for a past festival with nothing saved', () => {
    setState({}, { phase: 'post' });
    const { container } = render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('still lets a past festival delete its saved map', () => {
    setState({}, { phase: 'post', map: ready });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete downloaded map' }));
    expect(h.removeMap).toHaveBeenCalledTimes(1);
  });

  it('shows the map download percentage and a progress bar while it downloads', () => {
    setState({}, { map: { status: 'syncing', syncedAt: null }, mapProgress: 0.42 });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    open();
    expect(screen.getByText(/Downloading the map: 42%/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Map download progress' })).toHaveAttribute('value', '0.42');
  });

  it('deletes the downloaded map only when one is stored', () => {
    setState({}, { map: { status: 'idle', syncedAt: null } });
    const { unmount } = render(<OfflineReadinessCard festivalId="fest-1" />);
    open();
    expect(screen.queryByRole('button', { name: 'Delete downloaded map' })).not.toBeInTheDocument();
    unmount();
    setState({}, { map: ready });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete downloaded map' }));
    expect(h.removeMap).toHaveBeenCalledTimes(1);
  });

  it('announces the overall state once, from a region mounted before the download starts', () => {
    const { rerender } = render(<OfflineReadinessCard festivalId="fest-1" />);
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    const say = (sections: Parameters<typeof setState>[0]) => {
      setState(sections);
      rerender(<OfflineReadinessCard festivalId="fest-1" className={JSON.stringify(sections)} />);
      expect(screen.getByRole('status')).toBe(status);
      return status.textContent;
    };
    expect(say({ schedule: { status: 'syncing', syncedAt: null } })).toBe('Offline download started');
    expect(say({ schedule: ready, weather: { status: 'error', syncedAt: null } })).toBe('Offline download failed');
    expect(say({ schedule: ready })).toBe('');
    expect(say({ schedule: { status: 'syncing', syncedAt: null } })).toBe('Offline download started');
    expect(say({ schedule: ready, picks: ready, crew: ready, weather: ready, art: ready })).toBe('Offline download complete');
  });

  it('announces a result only for a download it saw run, for that festival', () => {
    const saved = { schedule: ready, picks: ready, crew: ready, weather: ready, art: ready };
    const syncing: Sec = { status: 'syncing', syncedAt: null };
    setState(saved, { map: idle });
    const { rerender } = render(<OfflineReadinessCard festivalId="fest-1" />);
    const say = (festivalId: string, map: Sec) => {
      setState(saved, { map });
      rerender(<OfflineReadinessCard festivalId={festivalId} />);
      return screen.getByRole('status').textContent;
    };
    // The saved map is read from the cache after the first render, so this is not a finished download.
    expect(say('fest-1', ready)).toBe('');
    expect(say('fest-1', syncing)).toBe('Offline download started');
    expect(say('fest-1', ready)).toBe('Offline download complete');
    expect(say('fest-2', idle)).toBe('');
    expect(say('fest-2', ready)).toBe('');
  });

  it('stays silent about a failure stored before it mounted', () => {
    setState({ schedule: ready, weather: { status: 'error', syncedAt: null } });
    render(<OfflineReadinessCard festivalId="fest-1" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  describe('hidden tab', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('changes no live region text as the saved ages advance', () => {
      const saved: Sec = { status: 'ready', syncedAt: Date.now() };
      setState({ schedule: saved, picks: saved, crew: saved, weather: saved, art: saved });
      const { container } = render(<OfflineReadinessCard festivalId="fest-1" />);
      open();
      const live = () => [...container.querySelectorAll('[aria-live], [role=status], [role=alert]')].map((el) => el.textContent);
      const before = live();
      expect(before.length).toBeGreaterThan(0);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(screen.getAllByText('saved 1m ago')).toHaveLength(5);
      expect(live()).toEqual(before);
    });

    it('skips the tick while hidden and shows the right age as soon as the tab is visible', () => {
      setState({ schedule: { status: 'ready', syncedAt: Date.now() } });
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      render(<OfflineReadinessCard festivalId="fest-1" />);
      open();
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(screen.getByText('saved just now')).toBeInTheDocument();

      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.getByText('saved 10m ago')).toBeInTheDocument();
    });
  });
});
