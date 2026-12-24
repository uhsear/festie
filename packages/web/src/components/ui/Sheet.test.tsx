import { useState } from 'react';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Sheet from './Sheet';

// jsdom has no pointer capture; vaul calls it on pointerdown inside the sheet.
beforeAll(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
});

describe('Sheet', () => {
  it('renders the title and children', () => {
    render(
      <Sheet open onOpenChange={vi.fn()} title="Pending changes">
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.getByRole('dialog', { name: 'Pending changes' })).toBeInTheDocument();
    expect(screen.getByText('Body')).toBeInTheDocument();
  });

  it('draws its backdrop with the shared scrim token', () => {
    render(
      <Sheet open onOpenChange={vi.fn()} title="Pending changes">
        <p>Body</p>
      </Sheet>,
    );
    const overlay = document.querySelector('[data-vaul-overlay]');
    expect(overlay?.className).toContain('bg-[var(--color-scrim)]');
  });

  it('lets a long unbroken title wrap inside a shrinkable column so Close stays in the panel', () => {
    const title = 'A'.repeat(60);
    render(
      <Sheet open onOpenChange={vi.fn()} title={title}>
        <p>Body</p>
      </Sheet>,
    );
    const heading = screen.getByText(title);
    expect(heading).toHaveClass('break-words');
    expect(heading.parentElement).toHaveClass('min-w-0');
    expect(heading.parentElement?.parentElement).toHaveClass('min-w-0');
  });

  it('calls onOpenChange(false) when Close is pressed', async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Pending changes">
        <p>Body</p>
      </Sheet>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('marks the sheet a focus sink only when it opens with no opener, such as from a URL', async () => {
    const { unmount } = render(
      <Sheet open onOpenChange={vi.fn()} title="Deep link">
        <p>Body</p>
      </Sheet>,
    );
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
    expect(screen.getByRole('dialog')).toHaveAttribute('data-focus-sink');
    unmount();

    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    render(
      <Sheet open onOpenChange={vi.fn()} title="From a control">
        <p>Body</p>
      </Sheet>,
    );
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
    expect(screen.getByRole('dialog')).not.toHaveAttribute('data-focus-sink');
    opener.remove();
  });

  it('returns focus to the opener on Escape', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Sheet open={open} onOpenChange={setOpen} title="Pending changes">
            <p>Body</p>
          </Sheet>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    // jsdom 31 applies vaul's exit animations but never fires animationend, so Radix keeps them mounted.
    await waitFor(() => {
      document.querySelectorAll('[data-state="closed"]').forEach((el) => {
        const end = Object.assign(new Event('animationend', { bubbles: true }), {
          animationName: getComputedStyle(el).animationName,
        });
        act(() => void el.dispatchEvent(end));
      });
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
    });
  });

  it('falls back to the main region when the opener is gone', async () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    document.body.append(main);
    function Harness() {
      const [open, setOpen] = useState(false);
      const [showOpener, setShowOpener] = useState(true);
      return (
        <>
          {showOpener && (
            <button type="button" onClick={() => setOpen(true)}>
              Open
            </button>
          )}
          <Sheet open={open} onOpenChange={setOpen} title="Pending changes">
            <button type="button" onClick={() => setShowOpener(false)}>
              Drop opener
            </button>
          </Sheet>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Drop opener' }));
    await user.keyboard('{Escape}');
    await waitFor(() => {
      document.querySelectorAll('[data-state="closed"]').forEach((el) => {
        const end = Object.assign(new Event('animationend', { bubbles: true }), {
          animationName: getComputedStyle(el).animationName,
        });
        act(() => void el.dispatchEvent(end));
      });
      expect(main).toHaveFocus();
    });
    main.remove();
  });

  describe('mounted on first open', () => {
    // jsdom 31 applies vaul's exit animations but never fires animationend, so Radix keeps them mounted.
    const finishExit = () =>
      document.querySelectorAll('[data-state="closed"]').forEach((el) => {
        const end = Object.assign(new Event('animationend', { bubbles: true }), { animationName: getComputedStyle(el).animationName });
        act(() => void el.dispatchEvent(end));
      });

    function Harness({ startOpen = false }: { startOpen?: boolean }) {
      const [open, setOpen] = useState(startOpen);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Sheet open={open} onOpenChange={setOpen} title="Pending changes">
            <p>Body</p>
          </Sheet>
        </>
      );
    }

    it('renders nothing while it has never been open', () => {
      render(<Harness />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.querySelector('[data-vaul-overlay]')).toBeNull();
      expect(document.querySelector('[data-vaul-drawer]')).toBeNull();
    });

    it('opens from closed with the enter animation, and again after a close', async () => {
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expect(getComputedStyle(screen.getByRole('dialog')).animationName).not.toBe('none');
      await user.keyboard('{Escape}');
      await waitFor(() => {
        finishExit();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Body')).toBeInTheDocument();
    });

    it('plays the enter animation when it mounts already open, as from a deep link', () => {
      render(<Harness startOpen />);
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
      expect(getComputedStyle(screen.getByRole('dialog')).animationName).not.toBe('none');
    });

    it('takes focus again when it is reopened during the exit', async () => {
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'closed');
      // `hidden`: the leaving sheet still hides the page from the accessibility tree.
      await user.click(screen.getByRole('button', { name: 'Open', hidden: true }));
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
    });

    it('leaves focus on a control the user moved to during the exit', async () => {
      const user = userEvent.setup();
      render(<Harness />);
      const other = document.body.appendChild(document.createElement('button'));
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await user.keyboard('{Escape}');
      act(() => other.focus());
      await waitFor(() => {
        finishExit();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await act(() => new Promise((done) => setTimeout(done, 5)));
      expect(other).toHaveFocus();
      other.remove();
    });

    it('stays mounted through the exit, so the exit animation runs before focus returns', async () => {
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await user.keyboard('{Escape}');
      // Closed but still in the tree: the exit animation is playing.
      const leaving = screen.getByRole('dialog');
      expect(leaving).toHaveAttribute('data-state', 'closed');
      expect(getComputedStyle(leaving).animationName).not.toBe('none');
      await waitFor(() => {
        finishExit();
        expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
      });
    });
  });
});
