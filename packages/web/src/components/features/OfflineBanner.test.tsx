import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { closeForPageBack } from '../../hooks/usePageBackCloses';
import OfflineBanner from './OfflineBanner';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FailedSyncItem } from '@festie/shared/stores/uiStore';
import { useAuthStore } from '@festie/shared/stores/authStore';
import type { User } from '@festie/shared';

interface MockState {
  offlineMode: boolean;
  pendingSync: number;
  failedSync: FailedSyncItem[];
  dismissFailedSync: (clientId: string) => void;
  clearFailedSync: () => void;
}

const dismissFailedSync = vi.fn();
const clearFailedSync = vi.fn();

const mockToast = vi.fn();
const mockProcessQueue = vi.fn();
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: mockToast }) }));
vi.mock('../../hooks/useOfflineQueueBridge', () => ({ useOfflineQueueContext: () => ({ processQueue: mockProcessQueue }) }));

vi.mock('@festie/shared/stores/uiStore', () => {
  const storeState = {
    offlineMode: false,
    pendingSync: 0,
    failedSync: [] as FailedSyncItem[],
  };
  const mockStore = vi.fn((selector: (s: typeof storeState) => unknown) => selector(storeState));
  // getState() backs the imperative addFailedSync/dismiss calls in the sheet.
  (mockStore as unknown as { getState: () => unknown }).getState = () => storeState;
  (mockStore as unknown as { subscribe: () => () => void }).subscribe = () => () => {};
  // The real authStore resets the count and the failed list when another account signs in.
  (mockStore as unknown as { setState: typeof setStoreState }).setState = (patch) => setStoreState(patch);
  return { useUIStore: mockStore };
});

function setStoreState(state: Partial<MockState>) {
  const full: MockState = {
    offlineMode: false,
    pendingSync: 0,
    failedSync: [],
    dismissFailedSync,
    clearFailedSync,
    ...state,
  };
  vi.mocked(useUIStore).mockImplementation(((selector: (s: typeof full) => unknown) => selector(full)) as never);
  (useUIStore as unknown as { getState: () => unknown }).getState = () => full;
}

function failedItem(overrides: Partial<FailedSyncItem> = {}): FailedSyncItem {
  return {
    clientId: 'c1',
    label: 'Add poll',
    method: 'POST',
    url: '/crews/x/polls',
    body: { question: 'pizza?' },
    error: 'Conflict',
    at: Date.now(),
    ...overrides,
  };
}

describe('OfflineBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    useAuthStore.setState({ user: { id: 'u1' } as User });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps an empty live region mounted when online with no pending sync and no failures', () => {
    setStoreState({ offlineMode: false, pendingSync: 0 });
    render(<OfflineBanner />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  it('fills the same live region node when the bar appears, so the announcement is not skipped', () => {
    setStoreState({ offlineMode: false, pendingSync: 0 });
    const { rerender } = render(<OfflineBanner />);
    const region = screen.getByRole('status');
    setStoreState({ offlineMode: true });
    rerender(<OfflineBanner />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent(/Offline, showing your saved schedule/);
  });

  it('renders offline banner when offlineMode is true', () => {
    setStoreState({ offlineMode: true });
    render(<OfflineBanner />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  it('sits in flow (not fixed over the header) and wraps its message', () => {
    setStoreState({ offlineMode: true });
    render(<OfflineBanner />);
    const bar = screen.getByRole('status');
    expect(bar.className).not.toMatch(/\bfixed\b/);
    expect(bar.className).toContain('shrink-0');
    expect(screen.getByText(/offline/i).className).not.toMatch(/truncate|line-clamp/);
  });

  it('puts the pending count in the offline sentence, not in a bare pill', () => {
    setStoreState({ offlineMode: true, pendingSync: 3 });
    render(<OfflineBanner />);
    expect(screen.getByText('Offline, 3 changes waiting. They send when you reconnect.')).toBeInTheDocument();
    expect(screen.queryByText('3')).not.toBeInTheDocument();
  });

  it('shows syncing state when online with pending mutations', () => {
    setStoreState({ offlineMode: false, pendingSync: 2 });
    render(<OfflineBanner />);
    expect(screen.getByText(/Syncing 2 pending changes/)).toBeInTheDocument();
  });

  it('shows singular "change" for 1 pending mutation', () => {
    setStoreState({ offlineMode: false, pendingSync: 1 });
    render(<OfflineBanner />);
    expect(screen.getByText(/Syncing 1 pending change…/)).toBeInTheDocument();
  });

  it('renders offline as a slim persistent row with no dismiss control', () => {
    setStoreState({ offlineMode: true });
    render(<OfflineBanner />);
    const row = screen.getByRole('status');
    expect(row).toHaveClass('py-1', 'bg-bg-secondary');
    expect(row.className).not.toMatch(/bg-accent-amber/);
    expect(screen.queryByLabelText('Dismiss offline notice')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('puts amber on the offline icon only', () => {
    setStoreState({ offlineMode: true });
    const { container } = render(<OfflineBanner />);
    expect(container.querySelector('svg')).toHaveClass('text-accent-amber');
  });

  it('disables Sync now while draining, then says the changes are safe when the count did not drop', async () => {
    setStoreState({ offlineMode: false, pendingSync: 3 });
    let release: () => void = () => {};
    mockProcessQueue.mockReturnValue(new Promise<void>((res) => (release = res)));
    render(<OfflineBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    const busy = screen.getByRole('button', { name: 'Syncing…' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    expect(busy).toHaveAttribute('aria-busy', 'true');
    release();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Still can't reach the server. Your changes are safe. They send on their own when it's back.", 'info', 5000));
    expect(screen.getByRole('button', { name: 'Sync now' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('says the drain is already running when processQueue reports busy', async () => {
    setStoreState({ offlineMode: false, pendingSync: 3 });
    mockProcessQueue.mockResolvedValue({ busy: true, deferredUntil: null });
    render(<OfflineBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Already syncing. Hang on.', 'info', 5000));
  });

  it('says the server asked us to wait when processQueue reports a rate limit', async () => {
    setStoreState({ offlineMode: false, pendingSync: 3 });
    mockProcessQueue.mockResolvedValue({ busy: false, deferredUntil: Date.now() + 10_000 });
    render(<OfflineBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('The server asked us to wait'), 'info', 5000),
    );
  });

  it('keeps the live region count-free so a drain is not one announcement per change', () => {
    setStoreState({ offlineMode: false, pendingSync: 5 });
    const { rerender } = render(<OfflineBanner />);
    const before = screen.getByRole('status').querySelector('.sr-only')?.textContent;
    setStoreState({ offlineMode: false, pendingSync: 4 });
    rerender(<OfflineBanner />);
    expect(screen.getByRole('status').querySelector('.sr-only')?.textContent).toBe(before);
    expect(before).not.toMatch(/\d/);
  });

  it('announces "Back online" in the same live region when offline ends with nothing failed, then clears', () => {
    vi.useFakeTimers();
    setStoreState({ offlineMode: true, pendingSync: 2 });
    const { rerender } = render(<OfflineBanner />);
    const region = screen.getByRole('status');
    setStoreState({ offlineMode: false, pendingSync: 0 });
    rerender(<OfflineBanner />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('Back online. All changes synced.');
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(region).toHaveTextContent('Back online. All changes synced.');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(region).toBeEmptyDOMElement();
  });

  it('claims no sync when nothing had waited in the queue, because an organizer edit can still be unsaved', () => {
    setStoreState({ offlineMode: true, pendingSync: 0 });
    const { rerender } = render(<OfflineBanner />);
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('Picks and crew changes send when you reconnect.');
    expect(region).not.toHaveTextContent(/(^|\. )Changes/);
    setStoreState({ offlineMode: false, pendingSync: 0 });
    rerender(<OfflineBanner />);
    expect(region.querySelector('span[aria-hidden="true"]')).toHaveTextContent(/^Back online\.$/);
    expect(region).not.toHaveTextContent('All changes synced');
  });

  it('says the changes synced when one was queued during the wait and sent before it ended', () => {
    setStoreState({ offlineMode: true, pendingSync: 0 });
    const { rerender } = render(<OfflineBanner />);
    for (const state of [{ offlineMode: true, pendingSync: 1 }, { offlineMode: false, pendingSync: 1 }, { offlineMode: false, pendingSync: 0 }]) {
      setStoreState(state);
      rerender(<OfflineBanner />);
    }
    expect(screen.getByRole('status')).toHaveTextContent('Back online. All changes synced.');
  });

  it('does not announce recovery on first render or when a failure remains', () => {
    setStoreState({ offlineMode: false, pendingSync: 0 });
    const { rerender } = render(<OfflineBanner />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    setStoreState({ offlineMode: true });
    rerender(<OfflineBanner />);
    setStoreState({ offlineMode: false, failedSync: [failedItem()] });
    rerender(<OfflineBanner />);
    expect(screen.queryByText(/Back online/)).not.toBeInTheDocument();
  });

  it('hides the syncing sign from assistive tech, and nothing moves', () => {
    setStoreState({ offlineMode: false, pendingSync: 1 });
    const { container } = render(<OfflineBanner />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('[class*="animate-"]')).toBeNull();
  });

  it('takes one of the two places for notices only while a change failed', () => {
    setStoreState({ failedSync: [failedItem()] });
    const { rerender } = render(<OfflineBanner />);
    expect(screen.getByRole('status')).toHaveAttribute('data-failed');
    setStoreState({ offlineMode: true });
    rerender(<OfflineBanner />);
    expect(screen.getByRole('status')).not.toHaveAttribute('data-failed');
  });

  it('stays quiet after Sync now when the pending count dropped', async () => {
    setStoreState({ offlineMode: false, pendingSync: 3 });
    mockProcessQueue.mockImplementation(async () => setStoreState({ offlineMode: false, pendingSync: 0 }));
    render(<OfflineBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(mockProcessQueue).toHaveBeenCalled());
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('marks the failed bar with a warning icon, not a pulsing dot', () => {
    setStoreState({ failedSync: [failedItem()] });
    const { container } = render(<OfflineBanner />);
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector('.animate-pulse')).toBeNull();
  });

  it('shows Flush Now button during syncing state', () => {
    setStoreState({ offlineMode: false, pendingSync: 5 });
    render(<OfflineBanner />);
    expect(screen.getByText('Sync now')).toBeInTheDocument();
  });

  it('does not show dismiss button during syncing state', () => {
    setStoreState({ offlineMode: false, pendingSync: 5 });
    render(<OfflineBanner />);
    expect(screen.queryByLabelText('Dismiss offline notice')).not.toBeInTheDocument();
  });

  it('has role=status and aria-live=polite (polite connectivity banner, not an assertive alert)', () => {
    setStoreState({ offlineMode: true });
    render(<OfflineBanner />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveAttribute('aria-live', 'polite');
  });

  // ── Signed out: an expired session keeps the queue ──────────────
  it.each([
    [false, 3, '3 changes waiting. Sign in to send them.'],
    [false, 1, '1 change waiting. Sign in to send it.'],
    [true, 3, 'Offline, 3 changes waiting. Sign in to send them.'],
  ])('asks a signed-out user to sign in, with no sync claim or action (offline %s, %i waiting)', (offlineMode, pendingSync, text) => {
    useAuthStore.setState({ user: null });
    setStoreState({ offlineMode, pendingSync });
    const { container } = render(<OfflineBanner />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(container.querySelector('.sr-only')).toHaveTextContent(/Sign in to send your changes\.$/);
    expect(screen.queryByText(/Syncing|when you reconnect/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeNull();
  });

  it('keeps the plain offline row for a guest with nothing waiting', () => {
    useAuthStore.setState({ user: null });
    setStoreState({ offlineMode: true });
    render(<OfflineBanner />);
    expect(screen.getByText(/Offline, showing your saved schedule/)).toBeInTheDocument();
  });

  it('does not blame the server when the session ends during Sync now', async () => {
    setStoreState({ pendingSync: 3 });
    mockProcessQueue.mockImplementation(async () => {
      useAuthStore.setState({ user: null });
      return { busy: false, deferredUntil: null };
    });
    render(<OfflineBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('3 changes waiting. Sign in to send them.')).toBeInTheDocument();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('does not say "All changes synced" when the session ends, or when another account then drops the queue', () => {
    setStoreState({ pendingSync: 3 });
    render(<OfflineBanner />);
    act(() => {
      useAuthStore.setState({ user: null });
    });
    expect(screen.getByText('3 changes waiting. Sign in to send them.')).toBeInTheDocument();
    act(() => {
      useAuthStore.setState({ user: { id: 'u2' } as User });
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  // ── FAILED state ────────────────────────────────────────────────
  it('keeps the offline state and waiting count on the failed bar', () => {
    setStoreState({ offlineMode: true, pendingSync: 2, failedSync: [failedItem()] });
    render(<OfflineBanner />);
    expect(screen.getByText("1 change couldn't sync. You're offline, 2 waiting")).toBeInTheDocument();
  });

  it('shows only the failure when online', () => {
    setStoreState({ offlineMode: false, failedSync: [failedItem()] });
    render(<OfflineBanner />);
    expect(screen.getByText("1 change couldn't sync")).toBeInTheDocument();
    expect(screen.queryByText(/You're offline/)).not.toBeInTheDocument();
  });

  it('pluralizes the failed count', () => {
    setStoreState({ failedSync: [failedItem({ clientId: 'a' }), failedItem({ clientId: 'b' })] });
    render(<OfflineBanner />);
    expect(screen.getByText("2 changes couldn't sync")).toBeInTheDocument();
  });

  it('lets the Review button inherit the banner text colour so it stays legible on the amber bar', () => {
    setStoreState({ failedSync: [failedItem({ label: 'Add meeting point' })] });
    render(<OfflineBanner />);
    expect(screen.getByRole('button', { name: "Review changes that couldn't sync" })).toHaveClass('text-inherit');
  });

  it('opens the PendingSyncSheet when Review is clicked', async () => {
    const user = userEvent.setup();
    setStoreState({ failedSync: [failedItem({ label: 'Add meeting point' })] });
    render(<OfflineBanner />);
    await user.click(screen.getByText('Review'));
    // The sheet is its own chunk; the first import compiles it, which is slow on a loaded CI runner.
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Add meeting point')).toBeInTheDocument();
  });

  it('closes the PendingSyncSheet when Back changes the page, and keeps Review in the bar', async () => {
    setStoreState({ failedSync: [failedItem()] });
    render(<OfflineBanner />);
    await userEvent.click(screen.getByText('Review'));
    await screen.findByRole('dialog', {}, { timeout: 5000 });
    act(() => closeForPageBack());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Review')).toBeInTheDocument();
  });
});
