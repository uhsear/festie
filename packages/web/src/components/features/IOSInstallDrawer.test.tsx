import { useState } from 'react';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import IOSInstallDrawer from './IOSInstallDrawer';

describe('IOSInstallDrawer', () => {
  it('renders nothing when closed', () => {
    render(<IOSInstallDrawer open={false} onClose={vi.fn()} />);
    expect(screen.queryByText('Add Festie to Home Screen')).not.toBeInTheDocument();
  });

  it('shows the install steps when open', () => {
    render(<IOSInstallDrawer open onClose={vi.fn()} />);
    expect(screen.getByText('Add Festie to Home Screen')).toBeInTheDocument();
    expect(screen.getByText('Add to Home Screen')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('reports "later" and "got-it" from the action buttons', () => {
    const onClose = vi.fn();
    render(<IOSInstallDrawer open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));
    expect(onClose).toHaveBeenLastCalledWith('later');
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenLastCalledWith('got-it');
  });
});

describe('IOSInstallDrawer open and close', () => {
  // jsdom has no pointer capture; vaul calls it on pointerdown inside the sheet.
  beforeAll(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });

  function Harness({ onClose }: { onClose: (reason: string) => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Show steps
        </button>
        <IOSInstallDrawer open={open} onClose={(reason) => { onClose(reason); setOpen(false); }} />
      </>
    );
  }

  it('stays non-modal while open, plays its exit, and returns focus to the control that opened it', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show steps' }));
    expect(screen.getByRole('dialog', { name: 'Add Festie to Home Screen' })).toHaveAttribute('data-state', 'open');
    // Non-modal: no scrim, so taps on the page behind still land.
    expect(document.querySelector('[data-vaul-overlay]')).toBeNull();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith('scrim');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'closed');
    await waitFor(() => {
      document.querySelectorAll('[data-state="closed"]').forEach((el) => {
        const end = Object.assign(new Event('animationend', { bubbles: true }), { animationName: getComputedStyle(el).animationName });
        act(() => void el.dispatchEvent(end));
      });
      expect(screen.getByRole('button', { name: 'Show steps' })).toHaveFocus();
    });
  });
});
