import { useState } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Sheet from './Sheet';

/** The glides played on `el`, each as its first and last place in px below the full height. */
function glidesOf(animate: { mock: { calls: unknown[][]; contexts: unknown[] } }, el: Element) {
  return animate.mock.calls
    .filter((_, i) => animate.mock.contexts[i] === el)
    .map(([frames]) => (frames as { translate: string[] }).translate.map((at) => parseFloat(at.split(' ')[1]!)))
    .map((path) => [path[0]!, path.at(-1)!] as const);
}

afterEach(() => vi.restoreAllMocks());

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
    const overlay = document.querySelector('[data-sheet-overlay]');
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

  it('keeps the last row out of the part that scrolls', () => {
    render(
      <Sheet open onOpenChange={vi.fn()} title="Share" footer={<button type="button">Share link</button>}>
        <p>Body</p>
      </Sheet>,
    );
    const body = document.querySelector('[data-sheet-body]')!;
    expect(body).toContainElement(screen.getByText('Body'));
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Share link' }));
  });

  it('scrolls the description with the body, so a long title leaves the buttons room at large text', () => {
    render(
      <Sheet open onOpenChange={vi.fn()} title="Join Night Owls" description="Crew of 6, room for 24 more">
        <p>Body</p>
      </Sheet>,
    );
    expect(document.querySelector('[data-sheet-body]')!.firstElementChild).toBe(screen.getByText('Crew of 6, room for 24 more'));
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Crew of 6, room for 24 more');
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
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus());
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
    await waitFor(() => expect(main).toHaveFocus());
    main.remove();
  });

  describe('mounted on first open', () => {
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
      expect(document.querySelector('[data-sheet-overlay]')).toBeNull();
      expect(document.querySelector('[data-sheet]')).toBeNull();
    });

    /** Rises from under the window to its full height. */
    const expectRise = (glides: ReturnType<typeof glidesOf>) => {
      expect(glides).toHaveLength(1);
      const [from, to] = glides[0]!;
      expect(from).toBeGreaterThan(window.innerHeight * 0.8);
      expect(to).toBe(0);
    };

    it('opens from closed with the enter animation, and again after a close', async () => {
      const animate = vi.spyOn(Element.prototype, 'animate');
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expectRise(glidesOf(animate, screen.getByRole('dialog')));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expectRise(glidesOf(animate, screen.getByRole('dialog')));
      expect(screen.getByText('Body')).toBeInTheDocument();
    });

    it('plays the enter animation when it mounts already open, as from a deep link', () => {
      const animate = vi.spyOn(Element.prototype, 'animate');
      render(<Harness startOpen />);
      expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
      expectRise(glidesOf(animate, screen.getByRole('dialog')));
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
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await act(() => new Promise((done) => setTimeout(done, 5)));
      expect(other).toHaveFocus();
      other.remove();
    });

    it('stays mounted through the exit, so the exit animation runs before focus returns', async () => {
      const animate = vi.spyOn(Element.prototype, 'animate');
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await user.keyboard('{Escape}');
      // Closed but still in the tree: the exit animation is playing.
      const leaving = screen.getByRole('dialog');
      expect(leaving).toHaveAttribute('data-state', 'closed');
      const [from, to] = glidesOf(animate, leaving).at(-1)!;
      expect(from).toBeLessThan(window.innerHeight * 0.3);
      expect(to).toBe(window.innerHeight);
      expect(screen.getByRole('button', { name: 'Open', hidden: true })).not.toHaveFocus();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus());
    });
  });
});
