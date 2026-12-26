import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { duration } from '@festie/shared/tokens';
import Toast from './Toast';
import Dialog from '../ui/Dialog';
import Sheet from '../ui/Sheet';
import Onboarding from '../features/Onboarding';
import { ApiClientError } from '@festie/shared/services/api';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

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

  it('keeps the same card in body while a modal opens and closes over it, with one Undo for assistive tech', async () => {
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: vi.fn() }]);
    const page = (open: boolean) => (
      <>
        <Dialog open={open} onOpenChange={vi.fn()} title="Edit">
          <p>Body</p>
        </Dialog>
        <Toast />
      </>
    );
    const { rerender } = render(page(false));
    const host = screen.getByRole('region', { name: 'Notifications' });
    const card = host.firstElementChild;

    rerender(page(true));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toContainElement(screen.getByRole('button', { name: 'Undo: Removed' })));
    expect(host.parentElement).toBe(document.body);
    expect(host.firstElementChild).toBe(card);

    rerender(page(false));
    await waitFor(() => expect(host).toContainElement(screen.getByRole('button', { name: 'Undo: Removed' })));
    expect(host.firstElementChild).toBe(card);
  });

  it('hides a stack that appears under an open modal from assistive tech and from Tab', async () => {
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo: vi.fn() }]);
    const page = (toast: boolean) => (
      <>
        <Dialog open onOpenChange={vi.fn()} title="Edit">
          <p>Body</p>
        </Dialog>
        {toast && <Toast />}
      </>
    );
    const { rerender } = render(page(false));
    const dialog = await screen.findByRole('dialog');
    rerender(page(true));
    await waitFor(() => expect(dialog).toContainElement(screen.getByRole('button', { name: 'Undo: Removed' })));
    const host = document.querySelector('[data-toast-host]')!;
    expect(host).toHaveAttribute('aria-hidden', 'true');
    for (const button of host.querySelectorAll('button')) expect(button).toHaveAttribute('tabindex', '-1');
  });

  it('leaves the modal open when the toast above it is pressed, and closes it for any other outside press', async () => {
    const onUndo = vi.fn();
    const onOpenChange = vi.fn();
    setupMockToast([{ id: '1', message: 'Removed', type: 'info', onUndo }]);
    render(
      <>
        <Dialog open onOpenChange={onOpenChange} title="Edit">
          <p>Body</p>
        </Dialog>
        <Toast />
      </>,
    );
    await screen.findByRole('dialog');
    // Radix listens for outside presses from a timer after it mounts.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(document.querySelector('[data-toast-host] [aria-label="Undo: Removed"]')!);
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(document.querySelector('.dialog-overlay')!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('rises above the buttons of a centred dialog that it would cover, and comes back down', async () => {
    setupMockToast([{ id: '1', message: 'Saved', type: 'success' }]);
    const box = (top: number, height: number) => new DOMRect(16, top, 288, height);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(78);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.textContent === 'Send' && this.tagName === 'BUTTON') return box(window.innerHeight - 110, 44);
      if (this.textContent === 'Cancel') return box(window.innerHeight - 58, 44);
      return box(20, 44);
    });
    const page = (open: boolean) => (
      <>
        <Dialog open={open} onOpenChange={vi.fn()} title="Edit">
          <button type="button">Send</button>
          <button type="button">Cancel</button>
        </Dialog>
        <Toast />
      </>
    );
    const { rerender } = render(page(false));
    const host = screen.getByRole('region', { name: 'Notifications' });
    host.style.bottom = '16px';
    rerender(page(true));
    // At rest the stack spans 94 to 16 px from the bottom edge, over both buttons; Send's top edge is at 110 px.
    await waitFor(() => expect(host.style.translate).toBe('0px -102px'));
    rerender(page(false));
    await waitFor(() => expect(host.style.translate).toMatch(/^0px( 0px)?$/));
    vi.restoreAllMocks();
  });

  it('rises above a bottom sheet, follows it when it grows, and stays at rest when the sheet leaves no room', async () => {
    setupMockToast([{ id: '1', message: 'Account created', type: 'success' }]);
    let sheetHeight = 200;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-sheet]') ? sheetHeight : 78;
    });
    let resize = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    try {
      const page = (open: boolean) => (
        <>
          <Sheet open={open} onOpenChange={vi.fn()} title="Invite">
            <button type="button">Join crew</button>
          </Sheet>
          <Toast />
        </>
      );
      const { rerender } = render(page(false));
      const host = screen.getByRole('region', { name: 'Notifications' });
      host.style.bottom = '16px';
      rerender(page(true));
      // 8 px above the sheet's top edge, from 16 px above the bottom of the screen.
      await waitFor(() => expect(host.style.translate).toBe('0px -192px'));
      sheetHeight = 260;
      act(() => resize());
      expect(host.style.translate).toBe('0px -252px');
      sheetHeight = window.innerHeight - 80;
      act(() => resize());
      expect(host.style.translate).toMatch(/^0px( 0px)?$/);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('clears the buttons of the first-run walkthrough, and Tab reaches the toast inside its card', async () => {
    localStorage.clear();
    setupMockToast([{ id: '1', message: 'Account created', type: 'success' }]);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(78);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(16, /^(Skip|Next)$/.test(this.textContent) ? window.innerHeight - 110 : 20, 288, 44);
    });
    const page = (walkthrough: boolean) => (
      <>
        {walkthrough && <Onboarding />}
        <Toast />
      </>
    );
    const { rerender } = render(page(false));
    const host = screen.getByRole('region', { name: 'Notifications' });
    host.style.bottom = '16px';
    rerender(page(true));
    await waitFor(() => expect(host.style.translate).toBe('0px -102px'));
    vi.restoreAllMocks();

    // The walkthrough takes the first focus a moment after it opens; a later focus() must not lose to it.
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true));
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'Next' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Dismiss: Account created' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Dismiss onboarding' })).toHaveFocus();
  });

  it.each([
    // 8 px above Send, the stack spans 22 px from the top edge down, over Close (20 to 64 px).
    ['covers Close to keep Send clear', 140, true, /^0px -102px$/],
    ['runs off the top of the screen to keep Send clear', 100, true, /^0px -102px$/],
    ['stays at rest over Close when there is no action to clear', 60, false, /^0px( 0px)?$/],
  ])('a stack too tall for a free place %s', async (_, room, action, translate) => {
    setupMockToast([{ id: '1', message: 'No signal', type: 'error' }]);
    const box = (top: number) => new DOMRect(16, top, 288, 44);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(window.innerHeight - room);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return box(this.textContent === 'Send' ? window.innerHeight - 110 : 20);
    });
    const page = (open: boolean) => (
      <>
        <Dialog open={open} onOpenChange={vi.fn()} title="Edit">
          {action && <button type="button">Send</button>}
        </Dialog>
        <Toast />
      </>
    );
    const { rerender } = render(page(false));
    const host = screen.getByRole('region', { name: 'Notifications' });
    host.style.bottom = '16px';
    rerender(page(true));
    await waitFor(() => expect(host).toHaveAttribute('aria-hidden', 'true'));
    expect(host.style.translate).toMatch(translate);
    vi.restoreAllMocks();
  });

  it.each([
    // The box spans 230 to 136 px from the bottom edge, so a stack just above Send would hide its lower part.
    ['rises above the message box of a dialog', 78, '0px -222px'],
    ['stays just above Send when there is no room above the message box', window.innerHeight - 150, '0px -102px'],
  ])('%s', async (_, height, translate) => {
    setupMockToast([{ id: '1', message: 'If you still need help, send it again.', type: 'warning' }]);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'TEXTAREA') return new DOMRect(16, window.innerHeight - 230, 288, 94);
      return new DOMRect(16, this.textContent === 'Send' ? window.innerHeight - 110 : 20, 288, 44);
    });
    const page = (open: boolean) => (
      <>
        <Dialog open={open} onOpenChange={vi.fn()} title="Send an SOS">
          <textarea aria-label="Message" />
          <button type="button">Send</button>
        </Dialog>
        <Toast />
      </>
    );
    const { rerender } = render(page(false));
    const host = screen.getByRole('region', { name: 'Notifications' });
    host.style.bottom = '16px';
    rerender(page(true));
    await waitFor(() => expect(host).toHaveAttribute('aria-hidden', 'true'));
    expect(host.style.translate).toBe(translate);
    vi.restoreAllMocks();
  });

  it('lets go of a toast that was held by focus in a modal that closed', async () => {
    setupMockToast([{ id: 'p1', message: 'Saved', type: 'success' }]);
    const page = (open: boolean) => (
      <>
        <Dialog open={open} onOpenChange={vi.fn()} title="Edit">
          <p>Body</p>
        </Dialog>
        <Toast />
      </>
    );
    const { rerender } = render(page(true));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toContainElement(screen.getByRole('button', { name: 'Dismiss: Saved' })));
    act(() => screen.getByRole('button', { name: 'Dismiss: Saved' }).focus());
    expect(mockUseToast().pauseToast).toHaveBeenCalledWith('p1', 'focus');
    rerender(page(false));
    await waitFor(() => expect(mockUseToast().resumeToast).toHaveBeenCalledWith('p1', 'focus'));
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
    expect(screen.getByText('Hello').closest('[data-toast-host] > div')).toHaveClass('bg-bg-card', 'rounded', 'border-border-input');
  });

  it('hides the close icon from assistive tech and drops the solid-white hover', () => {
    setupMockToast([{ id: '1', message: 'Hi', type: 'info' }]);
    render(<Toast />);
    const close = screen.getByLabelText('Dismiss: Hi');
    expect(close.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(close.className).not.toContain('bg-opacity');
  });

  it('colours the error sign with the danger token', () => {
    setupMockToast([{ id: '1', message: 'Failed', type: 'error' }]);
    render(<Toast />);
    expect(screen.getByText('Failed').closest('[data-toast-host] > div')!.querySelector('svg')).toHaveClass('text-text-danger');
  });

  it('sizes the words of a toast by their length, so short words keep Undo on their row', () => {
    setupMockToast([{ id: '1', message: 'Pick removed', type: 'info', onUndo: vi.fn() }]);
    render(<Toast />);
    const words = screen.getByText('Pick removed');
    expect(words.closest('[data-toast-host] > div')).toHaveClass('[--words:auto]');
    expect(words.closest('.min-h-11')).toHaveClass('flex-[999_1_var(--words,11rem)]');
  });

  it('shows the newest toast alone, and keeps an older one that holds the focus', () => {
    setupMockToast([
      { id: '1', message: 'Removed', type: 'info', onUndo: vi.fn() },
      { id: '2', message: 'Saved', type: 'success' },
    ]);
    render(<Toast />);
    // The rule is CSS on every card: hidden, unless it is the last or holds the focus. Undo of a hidden one still answers Ctrl+Z.
    for (const message of ['Removed', 'Saved']) {
      expect(screen.getByText(message).closest('[data-toast-host] > div')).toHaveClass('not-last:not-focus-within:hidden');
    }
  });
});

describe('swipe', () => {
  const at = (clientX: number) => ({ clientX, pointerId: 1, button: 0, buttons: 1 });
  const hold = () => new Promise((resolve) => setTimeout(resolve, 130));

  function renderCard(toast: { onUndo?: () => void; leaving?: boolean } = {}) {
    setupMockToast([{ id: 's1', message: 'Removed', type: 'info', ...toast }]);
    render(<Toast />);
    const card = document.querySelector<HTMLElement>('[data-toast-host] > div')!;
    card.setPointerCapture = vi.fn();
    vi.spyOn(card, 'offsetWidth', 'get').mockReturnValue(358);
    return card;
  }

  it('follows the finger 1:1 after 8 px, and captures it only then', () => {
    const card = renderCard();
    fireEvent.pointerDown(card, at(100));
    fireEvent.pointerMove(card, at(107));
    expect(card.setPointerCapture).not.toHaveBeenCalled();
    expect(card.style.translate).toBe('');
    fireEvent.pointerMove(card, at(108));
    expect(card.setPointerCapture).toHaveBeenCalledWith(1);
    expect(mockUseToast().pauseToast).toHaveBeenCalledWith('s1', 'swipe');
    fireEvent.pointerMove(card, at(150));
    expect(card.style.translate).toBe('42px');
    expect(Number(card.style.opacity)).toBeCloseTo(1 - 42 / 358);
  });

  it.each([
    ['right', 190],
    ['left', 10],
  ])('past 80 px it leaves to the %s as Dismiss does, without the drop of .toast-leave', async (side, end) => {
    const onUndo = vi.fn();
    const card = renderCard({ onUndo });
    const undo = screen.getByRole('button', { name: 'Undo: Removed' });
    fireEvent.pointerDown(undo, at(100));
    fireEvent.pointerMove(undo, at(end));
    await hold();
    fireEvent.pointerUp(undo, at(end));
    fireEvent.click(undo, { detail: 1 });
    expect(mockUseToast().removeToast).toHaveBeenCalledExactlyOnceWith('s1');
    expect(onUndo).not.toHaveBeenCalled();
    expect(mockUseToast().pauseToast).not.toHaveBeenCalled();
    expect(card).toHaveAttribute('data-sent-to', side);
    expect(card).toHaveClass('pointer-events-none');
    expect(card).not.toHaveClass('toast-leave');
  });

  it('leaves on a short flick', async () => {
    const card = renderCard();
    fireEvent.pointerDown(card, at(100));
    fireEvent.pointerMove(card, at(110));
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.pointerMove(card, at(160));
    fireEvent.pointerUp(card, at(160));
    expect(mockUseToast().removeToast).toHaveBeenCalledWith('s1');
  });

  it.each(['pointerUp', 'pointerCancel'] as const)('comes back after a short slow swipe that ends with %s', async (end) => {
    const card = renderCard();
    fireEvent.pointerDown(card, at(100));
    fireEvent.pointerMove(card, at(160));
    await hold();
    fireEvent[end](card, at(160));
    expect(mockUseToast().removeToast).not.toHaveBeenCalled();
    expect(mockUseToast().resumeToast).toHaveBeenCalledWith('s1', 'swipe');
    expect(card.style.translate).toBe('');
    expect(card.style.opacity).toBe('');
  });

  it.each([
    ['the mouse is let go outside the card', (card: HTMLElement) => fireEvent.pointerLeave(card, at(103))],
    ['the release never reaches the card', () => {}],
  ])('forgets a press when %s, so a hover drags nothing and Undo still works', (_, lose) => {
    const onUndo = vi.fn();
    const card = renderCard({ onUndo });
    const undo = screen.getByRole('button', { name: 'Undo: Removed' });
    fireEvent.pointerDown(card, at(100));
    lose(card);
    fireEvent.pointerMove(card, { ...at(200), buttons: 0 });
    expect(card.style.translate).toBe('');
    fireEvent.pointerDown(undo, at(200));
    fireEvent.pointerUp(undo, { ...at(200), buttons: 0 });
    fireEvent.click(undo, { detail: 1 });
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it('ends a press as soon as the mouse leaves the card, but not a swipe', () => {
    const card = renderCard();
    fireEvent.pointerDown(card, at(100));
    fireEvent.pointerLeave(card, at(103));
    fireEvent.pointerMove(card, at(150));
    expect(card.style.translate).toBe('');
    fireEvent.pointerDown(card, at(100));
    fireEvent.pointerMove(card, at(150));
    fireEvent.pointerLeave(card, at(150));
    fireEvent.pointerMove(card, at(160));
    expect(card.style.translate).toBe('52px');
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

  it('keeps the toast until its .toast-leave animation has ended, and no longer', () => {
    const css = readFileSync('src/styles/animations.css', 'utf8');
    expect(css).toMatch(/\.toast-leave \{[^}]*animation: toast-out var\(--duration-fast\)/);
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
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <Caller />
          <Toast />
        </ToastProvider>,
      );
      fireEvent.click(screen.getByText('add'));
      fireEvent.click(screen.getByText('remove'));
      act(() => void vi.advanceTimersByTime(duration.fast - 1));
      expect(screen.getByText('Gone soon', { selector: 'p' })).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1));
      expect(screen.queryByText('Gone soon', { selector: 'p' })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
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
