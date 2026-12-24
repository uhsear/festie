import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NoteStatusLine } from './DetailNotesSection';

describe('NoteStatusLine', () => {
  it.each([
    ['saving', 'Saving…'],
    ['saved', 'Saved'],
    ['queued', 'Saved on this device — will send when online'],
    ['failed', 'Not saved.'],
  ] as const)('renders the %s status', (status, text) => {
    render(<NoteStatusLine status={status} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('marks a failed note save red and a queued one muted', () => {
    const { rerender } = render(<NoteStatusLine status="failed" />);
    expect(screen.getByRole('status')).toHaveClass('text-text-danger');
    rerender(<NoteStatusLine status="queued" />);
    expect(screen.getByRole('status')).toHaveClass('text-text-muted');
  });

  it('renders nothing visible for idle', () => {
    render(<NoteStatusLine status="idle" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('calls the retry callback', async () => {
    const onRetry = vi.fn();
    render(<NoteStatusLine status="failed" onRetry={onRetry} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
