import { useState } from 'react';
import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dialog from './Dialog';
import '@/test-a11y';

function renderDialog(onOpenChange = vi.fn()) {
  return render(
    <Dialog open onOpenChange={onOpenChange} title="Rename crew" description="Pick a new name.">
      <button type="button">Inside</button>
    </Dialog>,
  );
}

function Harness({ dropTriggerOnOpen = false }: { dropTriggerOnOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  const showTrigger = !(dropTriggerOnOpen && open);
  return (
    <>
      {showTrigger && (
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title="Rename crew">
        <button type="button">Inside</button>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('carries the motion classes whose data-state rules animate enter and exit', () => {
    renderDialog();
    expect(screen.getByRole('dialog').className).toContain('dialog-content');
    expect(document.querySelector('.dialog-overlay')).not.toBeNull();
  });

  it('renders the title, description and children', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Rename crew' })).toBeInTheDocument();
    expect(screen.getByText('Pick a new name.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inside' })).toBeInTheDocument();
  });

  it('has its description read out with the title', () => {
    renderDialog();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Pick a new name.');
  });

  it('lets a long description scroll away: only the title and Close stay in view', () => {
    renderDialog();
    const header = screen.getByRole('button', { name: 'Close' }).parentElement!;
    expect(header).toContainElement(screen.getByRole('heading', { name: 'Rename crew' }));
    expect(header).not.toContainElement(screen.getByText('Pick a new name.'));
  });

  it('uses an opaque surface and an overlay level that stacks nested dialogs', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Rename crew' });
    expect(dialog.className).toContain('bg-bg-secondary');
    // The translucent card fill is wrong for a dialog; only the daylight theme swaps to the white card colour.
    expect(dialog.className).not.toMatch(/(^|\s)bg-bg-card/);
    expect(dialog.className).toContain('[:root[data-theme=daylight]_&]:bg-bg-card');
    const overlay = document.querySelector('[data-state="open"].fixed.inset-0');
    expect(overlay?.className).toContain('z-[var(--z-modal)]');
    expect(overlay?.className).toContain('bg-[var(--color-scrim)]');
  });

  // jsdom has no layout: a sticky `top` counts from inside the scroller's padding, so it must cancel p-5.
  it('pins the header at the dialog edge, so it does not cover the first field', () => {
    renderDialog();
    const header = screen.getByRole('button', { name: 'Close' }).parentElement!;
    expect(header).toHaveClass('sticky', '-top-5');
  });

  it('keeps the last row at the bottom edge while the body scrolls, and a question has no X', () => {
    render(
      <Dialog question open onOpenChange={vi.fn()} title="Send SOS?" footer={<button type="button">Send</button>}>
        <span />
      </Dialog>,
    );
    expect(screen.getByRole('button', { name: 'Send' }).parentElement).toHaveClass('sticky', '-bottom-5', '-mb-5');
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('calls onOpenChange(false) on Escape', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.setup().keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('hides the description visually, disables Close and shows the icon when asked', () => {
    render(
      <Dialog
        open
        onOpenChange={vi.fn()}
        title="Send SOS"
        description="Alert the crew."
        hideDescription
        closeDisabled
        icon={<span data-testid="icon" />}
      >
        <span />
      </Dialog>,
    );
    expect(screen.getByText('Alert the crew.')).toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    expect(screen.getByRole('dialog', { name: 'Send SOS' })).toContainElement(screen.getByTestId('icon'));
  });

  it('ignores Escape while closeDisabled but still closes once enabled', async () => {
    const onOpenChange = vi.fn();
    const ui = (disabled: boolean) => (
      <Dialog open onOpenChange={onOpenChange} title="Report" closeDisabled={disabled}>
        <span />
      </Dialog>
    );
    const { rerender } = render(ui(true));
    await userEvent.setup().keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
    rerender(ui(false));
    await userEvent.setup().keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('has no structural a11y violations', async () => {
    renderDialog();
    await expect(screen.getByRole('dialog')).toBeAccessible();
  });

  it('returns focus to the trigger on close', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus());
  });

  it('moves focus to body without an error when the trigger is gone', async () => {
    const user = userEvent.setup();
    const onError = vi.spyOn(console, 'error');
    render(<Harness dropTriggerOnOpen />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(document.body);
    expect(onError).not.toHaveBeenCalled();
    onError.mockRestore();
  });

  it('focuses a data-autofocus field instead of Close, and Close otherwise', async () => {
    const { unmount } = render(
      <Dialog open onOpenChange={vi.fn()} title="T">
        <input aria-label="Name" data-autofocus />
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());
    unmount();
    renderDialog();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus());
  });

  it('focuses the card of a question when Cancel starts below its edge, so the focus is never out of view', async () => {
    const box = vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 353, 100, 66));
    onTestFinished(() => box.mockRestore());
    render(
      <Dialog question open onOpenChange={vi.fn()} title="Send SOS?" footer={<button type="button">Cancel</button>}>
        <textarea aria-label="Message" />
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
  });

  it('focuses Cancel in a question, so an unmarked field does not open the keyboard over the last row', async () => {
    render(
      <Dialog question open onOpenChange={vi.fn()} title="Send SOS?" footer={<button type="button">Cancel</button>}>
        <textarea aria-label="Message" />
      </Dialog>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
  });
});
