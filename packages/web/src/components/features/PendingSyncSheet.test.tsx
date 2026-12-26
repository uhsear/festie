import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PendingSyncSheet from './PendingSyncSheet';
import type { OfflineQueueBridge } from '@festie/shared/services';
import { OfflineQueueContext } from '../../hooks/useOfflineQueueBridge';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FailedSyncItem } from '@festie/shared/stores/uiStore';

const dismissFailedSync = vi.fn();
const clearFailedSync = vi.fn();
const { dismissFailed, dismissAllFailed, forgetFailed, toast } = vi.hoisted(() => ({
  dismissFailed: vi.fn(),
  dismissAllFailed: vi.fn(),
  forgetFailed: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@festie/shared/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/services')>()),
  dismissFailed,
  dismissAllFailed,
  forgetFailed,
}));

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast }) }));

interface MockState {
  offlineMode: boolean;
  failedSync: FailedSyncItem[];
  dismissFailedSync: typeof dismissFailedSync;
  clearFailedSync: typeof clearFailedSync;
}

vi.mock('@festie/shared/stores/uiStore', () => {
  const mockStore = vi.fn();
  (mockStore as unknown as { getState: () => unknown }).getState = () => ({
    dismissFailedSync,
    clearFailedSync,
  });
  (mockStore as unknown as { subscribe: () => () => void }).subscribe = () => () => {};
  return { useUIStore: mockStore };
});

function setStoreState(failedSync: FailedSyncItem[], offlineMode = false) {
  const state: MockState = { offlineMode, failedSync, dismissFailedSync, clearFailedSync };
  vi.mocked(useUIStore).mockImplementation(((selector: (s: typeof state) => unknown) => selector(state)) as never);
  (useUIStore as unknown as { getState: () => unknown }).getState = () => state;
}

function item(overrides: Partial<FailedSyncItem> = {}): FailedSyncItem {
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

function renderWithQueue(ui: React.ReactElement, queue: Omit<OfflineQueueBridge, 'discard' | 'rewrite'>) {
  return render(<OfflineQueueContext.Provider value={{ ...queue, discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) }}>{ui}</OfflineQueueContext.Provider>);
}

describe('PendingSyncSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dismissFailed.mockResolvedValue(undefined);
    dismissAllFailed.mockResolvedValue(undefined);
    forgetFailed.mockResolvedValue(undefined);
  });

  it('renders nothing and closes when there are no failed items', () => {
    const onClose = vi.fn();
    setStoreState([]);
    const { container } = render(<PendingSyncSheet onClose={onClose} />);
    expect(container.firstChild).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('lists each failed item with its label and error', () => {
    setStoreState([item({ label: 'Add meeting point', error: 'Conflict' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Add meeting point')).toBeInTheDocument();
    expect(screen.getByText('Conflict')).toBeInTheDocument();
  });

  it.each(['This set is gone', 'This set is gone.'])('joins the error "%s" and its age with one comma', (error) => {
    setStoreState([item({ error, at: Date.now() - 5 * 60_000 })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    expect(screen.getByText('This set is gone').parentElement).toHaveTextContent(/^This set is gone, 5m ago$/);
  });

  it('names each row in its Retry and Dismiss buttons', () => {
    setStoreState([item({ clientId: 'a', label: 'Add meeting point: Doomed one' }), item({ clientId: 'b', label: 'Update picks' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Try again Add meeting point: Doomed one' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss Update picks' })).toBeInTheDocument();
  });

  it('asks before a single Dismiss discards an unsynced edit, and keeps it on Cancel', async () => {
    const user = userEvent.setup();
    setStoreState([item({ clientId: 'abc' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Dismiss Add poll' }));
    expect(dismissFailed).not.toHaveBeenCalled();
    expect(screen.getByText('This change will be discarded and will not sync.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(dismissFailed).not.toHaveBeenCalled();
  });

  it('dismisses a single item (and its optimistic row) once confirmed', async () => {
    const user = userEvent.setup();
    setStoreState([item({ clientId: 'abc' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Dismiss Add poll' }));
    await user.click(screen.getAllByRole('button', { name: 'Dismiss' }).at(-1)!);
    expect(dismissFailed).toHaveBeenCalledWith('abc');
  });

  it('re-enqueues via the offline queue context on Retry', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockResolvedValue('abc');
    const processQueue = vi.fn().mockResolvedValue(undefined);
    setStoreState([item({ clientId: 'abc', url: '/crews/x/polls', method: 'POST' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue });
    await user.click(screen.getByText('Try again'));
    expect(queueMutation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'api', clientId: 'abc', url: '/crews/x/polls', method: 'POST' }),
    );
    // It clears the item from the failed list and storage but keeps its optimistic row: the queue owns the write.
    expect(forgetFailed).toHaveBeenCalledWith('abc');
    expect(dismissFailed).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Retrying 1 change', 'info');
  });

  it('keeps the row listed and tells the user when the retry cannot be re-queued', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockRejectedValue(new Error('quota'));
    setStoreState([item({ clientId: 'abc' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue: vi.fn() });
    await user.click(screen.getByText('Try again'));
    expect(forgetFailed).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/stays in the list/), 'error', 5000);
  });

  it('keeps the row listed when the queue did not take the retry, because a newer edit waits or storage is full', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockResolvedValue(null);
    setStoreState([item({ clientId: 'abc' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue: vi.fn() });
    await user.click(screen.getByText('Try again'));
    expect(queueMutation.mock.calls[0]![0]).toMatchObject({ onlyIfAbsent: true });
    expect(forgetFailed).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/stays in the list/), 'error', 5000);
  });

  it('says the retry is queued while offline', async () => {
    const user = userEvent.setup();
    setStoreState([item({ clientId: 'abc' })], true);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, {
      queueMutation: vi.fn().mockResolvedValue('abc'),
      processQueue: vi.fn().mockResolvedValue(undefined),
    });
    await user.click(screen.getByText('Try again'));
    expect(toast).toHaveBeenCalledWith("Queued. It will send when you're back online.", 'info');
  });

  it('reuses the old idempotency key, and the time it was first sent, when the failed write may have reached the server', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockResolvedValue('abc');
    setStoreState([{ ...item({ clientId: 'abc' }), idempotencyKey: 'old-key', maybeSent: true, sentAt: 7 } as FailedSyncItem]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue: vi.fn().mockResolvedValue(undefined) });
    await user.click(screen.getByText('Try again'));
    expect(queueMutation.mock.calls[0]![0]).toMatchObject({ idempotencyKey: 'old-key', maybeSent: true, sentAt: 7 });
  });

  it('tells the queue when the edit was made, so an older waiting write does not win over it', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockResolvedValue('abc');
    setStoreState([{ ...item({ clientId: 'abc' }), madeAt: 42 } as FailedSyncItem]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue: vi.fn().mockResolvedValue(undefined) });
    await user.click(screen.getByText('Try again'));
    expect(queueMutation.mock.calls[0]![0]).toMatchObject({ startedAt: 42 });
  });

  it('retries with a fresh idempotency key so the server does not replay a cached 4xx', async () => {
    const user = userEvent.setup();
    const queueMutation = vi.fn().mockResolvedValue('abc');
    setStoreState([item({ clientId: 'abc' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation, processQueue: vi.fn().mockResolvedValue(undefined) });
    await user.click(screen.getByText('Try again'));
    const key = queueMutation.mock.calls[0]![0].idempotencyKey as string;
    expect(key).toBeTruthy();
  });

  it('asks before Dismiss all discards unsynced edits, and keeps them on Cancel', async () => {
    const user = userEvent.setup();
    setStoreState([item({ clientId: 'a' }), item({ clientId: 'b' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    await user.click(screen.getByText('Dismiss all'));
    expect(dismissAllFailed).not.toHaveBeenCalled();
    expect(screen.getByText('These 2 changes will be discarded and will not sync.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(dismissAllFailed).not.toHaveBeenCalled();
  });

  it('clears all items once Dismiss all is confirmed', async () => {
    const user = userEvent.setup();
    setStoreState([item({ clientId: 'a' }), item({ clientId: 'b' })]);
    render(<PendingSyncSheet onClose={vi.fn()} />);
    await user.click(screen.getByText('Dismiss all'));
    const confirm = screen.getAllByRole('button', { name: 'Dismiss all' }).at(-1)!;
    await user.click(confirm);
    expect(dismissAllFailed).toHaveBeenCalled();
  });

  it('keeps the sheet open while Try again for all is in flight, even once the list empties', async () => {
    const user = userEvent.setup();
    const finishers: Array<() => void> = [];
    const processQueue = vi.fn(() => new Promise<void>((resolve) => finishers.push(resolve)));
    const queue = { queueMutation: vi.fn().mockResolvedValue('a'), processQueue, discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) };
    const onClose = vi.fn();
    setStoreState([item({ clientId: 'a' }), item({ clientId: 'b' })]);
    const { rerender } = renderWithQueue(<PendingSyncSheet onClose={onClose} />, queue);
    await user.click(screen.getByText('Try again for all'));
    setStoreState([]);
    rerender(<OfflineQueueContext.Provider value={queue}><PendingSyncSheet onClose={onClose} /></OfflineQueueContext.Provider>);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finishers.forEach((f) => f()));
    expect(onClose).toHaveBeenCalled();
  });
  it('shows a Retrying state, not "0 changes", while the list is empty and a retry drains', async () => {
    const user = userEvent.setup();
    const processQueue = vi.fn(() => new Promise<void>(() => {}));
    const queue = { queueMutation: vi.fn().mockResolvedValue('a'), processQueue, discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) };
    setStoreState([item({ clientId: 'a' })]);
    const { rerender } = renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, queue);
    await user.click(screen.getByText('Try again for all'));
    setStoreState([]);
    rerender(<OfflineQueueContext.Provider value={queue}><PendingSyncSheet onClose={vi.fn()} /></OfflineQueueContext.Provider>);
    expect(screen.getByText('Retrying your changes')).toBeTruthy();
    expect(screen.queryByText(/0 changes/)).toBeNull();
    expect(screen.queryByText('Dismiss all')).toBeNull();
  });

  it('marks only the row in flight as Retrying and blocks the others', async () => {
    const user = userEvent.setup();
    const processQueue = vi.fn(() => new Promise<void>(() => {}));
    const queue = { queueMutation: vi.fn().mockResolvedValue('a'), processQueue, discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) };
    setStoreState([item({ clientId: 'a', label: 'Add poll' }), item({ clientId: 'b', label: 'Add note' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, queue);
    await user.click(screen.getByRole('button', { name: 'Try again Add poll' }));
    const busy = screen.getByRole('button', { name: 'Retrying Add poll' });
    expect(busy).toHaveTextContent('Retrying…');
    expect(busy).toHaveAttribute('aria-busy', 'true');
    // One of two rows: the footer must not claim every change is retrying.
    expect(screen.getByRole('button', { name: 'Try again for all' })).toHaveTextContent('Try again for all');
    expect(screen.getByRole('button', { name: 'Dismiss all' })).toHaveAttribute('aria-disabled', 'true');
    const other = screen.getByRole('button', { name: 'Try again Add note' });
    expect(other).toHaveTextContent('Try again');
    expect(other).not.toHaveTextContent('Retrying');
    expect(other).toHaveAttribute('aria-disabled', 'true');
  });
  it('blocks Dismiss on the row being retried and leaves other rows dismissible', async () => {
    const user = userEvent.setup();
    const processQueue = vi.fn(() => new Promise<void>(() => {}));
    const queue = { queueMutation: vi.fn().mockResolvedValue('a'), processQueue, discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) };
    setStoreState([item({ clientId: 'a', label: 'Add poll' }), item({ clientId: 'b', label: 'Add note' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, queue);
    await user.click(screen.getByRole('button', { name: 'Try again Add poll' }));
    const busy = screen.getByRole('button', { name: 'Dismiss Add poll' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    await user.click(busy);
    expect(screen.queryByText('Dismiss this change?')).toBeNull();
    expect(screen.getByRole('button', { name: 'Dismiss Add note' })).toHaveAttribute('aria-disabled', 'false');
  });

  it('confirms a discard with a toast', async () => {
    const user = userEvent.setup();
    dismissFailed.mockResolvedValue(undefined);
    setStoreState([item({ clientId: 'a', label: 'Add poll' })]);
    renderWithQueue(<PendingSyncSheet onClose={vi.fn()} />, { queueMutation: vi.fn(), processQueue: vi.fn() });
    await user.click(screen.getByRole('button', { name: 'Dismiss Add poll' }));
    await user.click(screen.getAllByRole('button', { name: 'Dismiss' }).at(-1)!);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('Change discarded', 'info'));
  });
});
