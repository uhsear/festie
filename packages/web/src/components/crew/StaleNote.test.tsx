import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StaleNote from './StaleNote';

describe('StaleNote', () => {
  it('keeps an empty live region mounted while hidden, then fills it', () => {
    const { rerender } = render(<StaleNote show={false} onRetry={vi.fn()} />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    rerender(<StaleNote show onRetry={vi.fn()} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent("Couldn't refresh");
  });

  it('makes Retry a 44px target and shows Refreshing while the retry is pending', async () => {
    let finish: () => void = () => {};
    const onRetry = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<StaleNote show onRetry={onRetry} />);
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry.className).toContain('min-h-11');
    retry.focus();
    fireEvent.click(retry);
    const busy = screen.getByRole('button', { name: 'Refreshing…' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    expect(busy).toHaveFocus();
    fireEvent.click(busy);
    expect(onRetry).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
  });
});
