import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Toast from './Toast';
import Dialog from '../ui/Dialog';
import { ApiClientError } from '@festie/shared/services/api';

// Test Toast in isolation by mocking useToast and useToasts
vi.mock('../../lib/toastContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/toastContext')>();
  return {
    ...actual,
    useToast: vi.fn(),
    useToasts: vi.fn(),
  };
});

import { useToast, useToasts, ToastProvider } from '../../lib/toastContext';
const { useToast: realUseToast, useToasts: realUseToasts } =
  await vi.importActual<typeof import('../../lib/toastContext')>('../../lib/toastContext');
const mockUseToast = vi.mocked(useToast);
const mockUseToasts = vi.mocked(useToasts);

function setupMockToast(
  toasts: Array<{
    id: string;
    message: string;
    type: 'success' | 'error' | 'warning' | 'info';
    onUndo?: () => void;
    leaving?: boolean;
  }>,
) {
  mockUseToasts.mockReturnValue(toasts);
  mockUseToast.mockReturnValue({
    toast: vi.fn(),
    toastUndo: vi.fn(),
    toastError: vi.fn(),
    removeToast: vi.fn(),
    pauseToast: vi.fn(),
    resumeToast: vi.fn(),
  });
}

describe('Toast', () => {
  it('renders inside an open modal so its focus trap lets Tab reach Undo and Dismiss', async () => {
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: vi.fn() }]);
    render(
      <Dialog open onOpenChange={vi.fn()} title="Edit">
        <input aria-label="name" />
        <Toast />
      </Dialog>,
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toContainElement(screen.getByRole('button', { name: /^Undo:/ })));
    expect(dialog).toContainElement(screen.getByRole('button', { name: /^Dismiss:/ }));
  });

  it('renders no toast items when there are no toasts', () => {
    setupMockToast([]);
    render(<Toast />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('wraps the toasts in a named landmark so axe finds no content outside a region', () => {
    setupMockToast([{ id: '1', message: 'Hello', type: 'info' }]);
    render(<Toast />);
    expect(screen.getByRole('region', { name: 'Notifications' })).toContainElement(screen.getByText('Hello'));
  });

  it.each(['success', 'error', 'warning', 'info'] as const)(
    'renders a %s toast without a live role (the provider announces it)',
    (type) => {
      setupMockToast([{ id: '1', message: 'Hello', type }]);
      render(<Toast />);
      expect(screen.getByText('Hello')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('keeps the card interactive so hover can pause it, and lifts the stack above a sticky action bar', () => {
    setupMockToast([{ id: '1', message: 'Saved', type: 'success' }]);
    render(<Toast />);
    const card = screen.getByText('Saved').closest('.toast-enter')!;
    expect(card).toHaveClass('pointer-events-auto');
    expect(card.parentElement!.className).toContain('var(--sticky-bar-h,0px)');
  });

  it('renders multiple toasts', () => {
    setupMockToast([
      { id: '1', message: 'First', type: 'success' },
      { id: '2', message: 'Second', type: 'error' },
    ]);
    render(<Toast />);
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('calls removeToast when close button is clicked', async () => {
    const removeMock = vi.fn();
    mockUseToasts.mockReturnValue([{ id: 'toast-1', message: 'Bye', type: 'info' }]);
    mockUseToast.mockReturnValue({
      toast: vi.fn(),
      toastUndo: vi.fn(),
      toastError: vi.fn(),
      removeToast: removeMock,
      pauseToast: vi.fn(),
      resumeToast: vi.fn(),
    });
    const user = userEvent.setup();
    render(<Toast />);
    await user.click(screen.getByLabelText(/^Dismiss: /));
    expect(removeMock).toHaveBeenCalledWith('toast-1');
  });

  it('shows Undo button when onUndo is provided', () => {
    setupMockToast([{ id: '1', message: 'Deleted', type: 'info', onUndo: vi.fn() }]);
    render(<Toast />);
    expect(screen.getByText('Undo')).toBeInTheDocument();
  });

  it('does not show Undo button when onUndo is not provided', () => {
    setupMockToast([{ id: '1', message: 'Info', type: 'info' }]);
    render(<Toast />);
    expect(screen.queryByText('Undo')).not.toBeInTheDocument();
  });

  it('calls onUndo when Undo button is clicked', async () => {
    const undoFn = vi.fn();
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: undoFn }]);
    const user = userEvent.setup();
    render(<Toast />);
    await user.click(screen.getByText('Undo'));
    expect(undoFn).toHaveBeenCalledOnce();
  });

  it('does not run onUndo again while the toast is leaving', async () => {
    const undoFn = vi.fn();
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: undoFn, leaving: true }]);
    const user = userEvent.setup();
    render(<Toast />);
    await user.click(screen.getByText('Undo'));
    expect(undoFn).not.toHaveBeenCalled();
  });

  it('styles Undo as a full-opacity 14px control', () => {
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: vi.fn() }]);
    render(<Toast />);
    const cls = screen.getByRole('button', { name: 'Undo: Removed' }).className;
    expect(cls).not.toContain('opacity-75');
    expect(cls).toContain('text-sm');
  });

  it('closes the toast when Undo is tapped', async () => {
    setupMockToast([{ id: 'u1', message: 'Removed', type: 'info', onUndo: vi.fn() }]);
    const user = userEvent.setup();
    render(<Toast />);
    await user.click(screen.getByText('Undo'));
    expect(mockUseToast().removeToast).toHaveBeenCalledWith('u1');
  });

  it('pauses a plain toast on hover but not an undo toast (its action timer keeps running)', async () => {
    setupMockToast([
      { id: 'p1', message: 'Saved', type: 'success' },
      { id: 'u1', message: 'Removed', type: 'info', onUndo: vi.fn() },
    ]);
    const user = userEvent.setup();
    render(<Toast />);
    await user.hover(screen.getByText('Saved'));
    expect(mockUseToast().pauseToast).toHaveBeenCalledWith('p1', 'hover');
    await user.hover(screen.getByText('Removed'));
    expect(mockUseToast().pauseToast).not.toHaveBeenCalledWith('u1');
  });

  it('is not itself a live region, so only the provider regions announce', () => {
    setupMockToast([{ id: '1', message: 'Saved!', type: 'success' }]);
    render(<Toast />);
    const region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.querySelector('[aria-live]')).toBeNull();
    // The landmark region is not a live role.
    expect(region.querySelector('[role]:not([role="region"])')).toBeNull();
    expect(region).not.toHaveAttribute('aria-live');
  });

  it('renders no landmark while there are no toasts', () => {
    setupMockToast([]);
    render(<Toast />);
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('portals the stack to body, outside the app root, and gives it an opaque surface', () => {
    setupMockToast([{ id: '1', message: 'Hello', type: 'success' }]);
    const { container } = render(<Toast />);
    expect(container).not.toContainElement(screen.getByText('Hello'));
    expect(screen.getByRole('region', { name: 'Notifications' }).parentElement).toBe(document.body);
    expect(screen.getByText('Hello').closest('[class*="rounded-xl"]')?.className).toContain('bg-bg-secondary');
  });

  it('hides the close icon from assistive tech and drops the solid-white hover', () => {
    setupMockToast([{ id: '1', message: 'Hi', type: 'info' }]);
    render(<Toast />);
    const close = screen.getByLabelText('Dismiss: Hi');
    expect(close.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(close.className).not.toContain('bg-opacity');
  });

  it('colours error text with the danger token', () => {
    setupMockToast([{ id: '1', message: 'Failed', type: 'error' }]);
    render(<Toast />);
    expect(screen.getByText('Failed').closest('[class*="rounded-xl"]')?.className).toContain('text-[var(--color-text-danger)]');
  });
});

describe('toastError', () => {
  function Probe({ err }: { err: unknown }) {
    const toasts = realUseToasts();
    const { toastError } = realUseToast();
    return (
      <div>
        <button onClick={() => toastError(err, 'Fallback')}>go</button>
        {toasts.map((t) => (
          <p key={t.id}>{t.message}</p>
        ))}
      </div>
    );
  }

  it('shows the error message for a plain Error', async () => {
    render(
      <ToastProvider>
        <Probe err={new Error('x')} />
      </ToastProvider>,
    );
    await userEvent.setup().click(screen.getByText('go'));
    expect(screen.getByText('x', { selector: 'p' })).toBeInTheDocument();
  });

  it('shows the friendly 429 copy', async () => {
    render(
      <ToastProvider>
        <Probe err={new ApiClientError('Too many requests', 429, undefined, 30)} />
      </ToastProvider>,
    );
    await userEvent.setup().click(screen.getByText('go'));
    expect(screen.getByText('Too many tries. Wait 30 seconds and try again.', { selector: 'p' })).toBeInTheDocument();
  });
});

describe('toast exit', () => {
  it('plays the leave class, then unmounts after TOAST_EXIT_MS', async () => {
    mockUseToast.mockImplementation(realUseToast);
    mockUseToasts.mockImplementation(realUseToasts);
    function Caller() {
      const toasts = realUseToasts();
      const { toast, removeToast } = realUseToast();
      return (
        <div>
          <button onClick={() => toast('Gone soon', 'info', 0)}>add</button>
          <button onClick={() => removeToast(toasts[0]?.id ?? '')}>remove</button>
        </div>
      );
    }
    render(
      <ToastProvider>
        <Caller />
        <Toast />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByText('add'));
    expect(screen.getByText('Gone soon', { selector: 'p' }).closest('.toast-enter')).not.toBeNull();
    await user.click(screen.getByText('remove'));
    expect(screen.getByText('Gone soon', { selector: 'p' }).closest('.toast-leave')).not.toBeNull();
    await waitFor(() => expect(screen.queryByText('Gone soon', { selector: 'p' })).not.toBeInTheDocument());
  });
});

const undoSpy = vi.fn();

describe('ToastProvider live regions', () => {
  beforeEach(() => {
    mockUseToast.mockImplementation(realUseToast);
    mockUseToasts.mockImplementation(realUseToasts);
  });

  function Caller() {
    const { toast, toastUndo, toastError } = realUseToast();
    return (
      <div>
        <button onClick={() => toast('Saved!', 'success')}>success</button>
        <button onClick={() => toast('Failed', 'error')}>error</button>
        <button onClick={() => toast('Careful', 'warning')}>warning</button>
        <button onClick={() => toastUndo('Removed', () => undoSpy())}>undo</button>
        <button onClick={() => toastError(new Error('Boom'), 'Fallback')}>toastError</button>
        <button onClick={() => toastUndo('Kept Alpha.', () => undefined)}>undoSentence</button>
      </div>
    );
  }

  function renderProvider() {
    render(
      <ToastProvider>
        <Caller />
        <Toast />
      </ToastProvider>,
    );
    return {
      polite: screen.getByTestId('toast-live-polite'),
      assertive: screen.getByTestId('toast-live-assertive'),
    };
  }

  it('mounts empty polite and assertive regions before any toast', () => {
    const { polite, assertive } = renderProvider();
    expect(polite).toHaveAttribute('aria-live', 'polite');
    expect(polite).toBeEmptyDOMElement();
    expect(assertive).toHaveAttribute('aria-live', 'assertive');
    expect(assertive).toBeEmptyDOMElement();
  });

  it('writes non-alert toasts to the polite region only', async () => {
    const { polite, assertive } = renderProvider();
    await userEvent.setup().click(screen.getByText('success'));
    await waitFor(() => expect(polite).toHaveTextContent('Saved!'));
    expect(assertive).toBeEmptyDOMElement();
  });

  it.each([
    ['error', 'Failed'],
    ['warning', 'Careful'],
  ])('writes a %s toast to the assertive region only', async (label, message) => {
    const { polite, assertive } = renderProvider();
    await userEvent.setup().click(screen.getByText(label));
    await waitFor(() => expect(assertive).toHaveTextContent(message));
    expect(polite).toBeEmptyDOMElement();
  });

  it('announces toastUndo politely and keeps Undo reachable by keyboard', async () => {
    const { polite } = renderProvider();
    const user = userEvent.setup();
    await user.click(screen.getByText('undo'));
    await waitFor(() => expect(polite).toHaveTextContent('Removed. Press Control or Command Z to undo.'));
    const undo = screen.getByRole('button', { name: 'Undo: Removed' });
    for (let i = 0; i < 10 && document.activeElement !== undo; i++) await user.tab();
    expect(undo).toHaveFocus();
  });

  it('announces a message that ends in a period without doubling it', async () => {
    const { polite } = renderProvider();
    await userEvent.setup().click(screen.getByText('undoSentence'));
    await waitFor(() => expect(polite).toHaveTextContent('Kept Alpha. Press Control or Command Z to undo.'));
    expect(screen.getByRole('button', { name: 'Undo: Kept Alpha.' })).toBeInTheDocument();
  });

  it('Ctrl+Z fires the newest Undo toast once, from anywhere on the page', async () => {
    undoSpy.mockClear();
    renderProvider();
    const user = userEvent.setup();
    await user.click(screen.getByText('undo'));
    await user.keyboard('{Control>}z{/Control}');
    expect(undoSpy).toHaveBeenCalledTimes(1);
    await user.keyboard('{Meta>}z{/Meta}');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo: Removed' })).not.toBeInTheDocument());
    expect(undoSpy).toHaveBeenCalledTimes(1);
  });

  it('undoes from a focused text field when the user has not typed since the toast', async () => {
    undoSpy.mockClear();
    render(
      <ToastProvider>
        <Caller />
        <input aria-label="note" />
        <Toast />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByText('undo'));
    await user.click(screen.getByLabelText('note'));
    await user.keyboard('{Control>}z{/Control}');
    expect(undoSpy).toHaveBeenCalledOnce();
  });

  it('leaves Ctrl+Z to a focused text field the user has typed in since the toast', async () => {
    undoSpy.mockClear();
    render(
      <ToastProvider>
        <Caller />
        <input aria-label="note" />
        <Toast />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByText('undo'));
    await user.click(screen.getByLabelText('note'));
    await user.keyboard('a');
    await user.keyboard('{Control>}z{/Control}');
    expect(undoSpy).not.toHaveBeenCalled();
  });

  it('announces toastError assertively', async () => {
    const { assertive } = renderProvider();
    await userEvent.setup().click(screen.getByText('toastError'));
    await waitFor(() => expect(assertive).toHaveTextContent('Boom'));
  });

  it('re-announces an identical message by clearing before setting', async () => {
    const { polite } = renderProvider();
    const user = userEvent.setup();
    await user.click(screen.getByText('success'));
    await waitFor(() => expect(polite).toHaveTextContent('Saved!'));
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(polite.textContent ?? ''));
    observer.observe(polite, { childList: true, characterData: true, subtree: true });
    await user.click(screen.getByText('success'));
    await waitFor(() => expect(seen).toContain('Saved!'));
    observer.disconnect();
    expect(seen[0]).toBe('');
  });
});
