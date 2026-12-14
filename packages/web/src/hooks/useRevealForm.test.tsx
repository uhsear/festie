import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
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
});
