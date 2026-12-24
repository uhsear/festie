import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { useRevealForm } from './useRevealForm';

function Harness({ openKey }: { openKey: string | null }) {
  const ref = useRevealForm<HTMLFormElement>(openKey, 'edit-');
  return (
    <>
      <button id="edit-r1">Edit</button>
      {openKey && (
        <form ref={ref}>
          <input aria-label="first" />
        </form>
      )}
    </>
  );
}

describe('useRevealForm', () => {
  it('scrolls the form into view, focuses its first field, then returns focus to the Edit button', async () => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(<Harness openKey={null} />);
    rerender(<Harness openKey="r1" />);
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(screen.getByLabelText('first')).toHaveFocus();
    rerender(<Harness openKey={null} />);
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
    vi.useRealTimers();
  });

  it('leaves focus alone on close when the user has moved to another field', async () => {
    const ui = (openKey: string | null) => (
      <>
        <Harness openKey={openKey} />
        <input aria-label="outside" />
      </>
    );
    const { rerender } = render(ui('r1'));
    await waitFor(() => expect(screen.getByLabelText('first')).toHaveFocus());
    act(() => screen.getByLabelText('outside').focus());
    rerender(ui(null));
    expect(screen.getByLabelText('outside')).toHaveFocus();
  });

  it('focuses the marked target when the panel has no form field', async () => {
    function Panel() {
      const ref = useRevealForm('new');
      return (
        <div ref={ref}>
          <button>Cancel</button>
          <button data-reveal-focus>First choice</button>
        </div>
      );
    }
    render(<Panel />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'First choice' })).toHaveFocus());
  });
});
