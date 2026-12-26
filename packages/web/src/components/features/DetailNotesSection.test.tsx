import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SET_SHEET_COPY } from '@festie/shared/constants';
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

  it('says that both texts are kept, or why they cannot be, without a Try again that would fail the same way', () => {
    const { rerender } = render(<NoteStatusLine status="joined" onRetry={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent(SET_SHEET_COPY.status.noteJoined);
    expect(screen.getByRole('status')).toHaveClass('text-text-muted');
    rerender(<NoteStatusLine status="tooLong" onRetry={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent(SET_SHEET_COPY.status.noteTooLong);
    expect(screen.getByRole('status')).toHaveClass('text-text-danger');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
