import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SelectionBar from './SelectionBar';

describe('SelectionBar', () => {
  it('announces the count as it changes', () => {
    render(<SelectionBar count={3} actionLabel="Archive" onAction={() => {}} onClear={() => {}} />);
    expect(screen.getByText('3 selected')).toHaveAttribute('aria-live', 'polite');
  });

  it('renders nothing when nothing is selected', () => {
    const { container } = render(<SelectionBar count={0} actionLabel="Archive" onAction={() => {}} onClear={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('puts the act first, then Select all, then a named X', async () => {
    const [onAction, onAll, onClear] = [vi.fn(), vi.fn(), vi.fn()];
    render(<SelectionBar count={2} actionLabel="Delete" onAction={onAction} onAll={onAll} onClear={onClear} />);
    const buttons = within(screen.getByRole('region', { name: 'Selection' })).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Delete', 'Select all', 'Clear the selection']);
    for (const b of buttons) await userEvent.click(b);
    for (const f of [onAction, onAll, onClear]) expect(f).toHaveBeenCalledTimes(1);
  });

  it('writes a large count with a comma', () => {
    render(<SelectionBar count={1000} actionLabel="Delete" onAction={() => {}} onClear={() => {}} />);
    expect(screen.getByText('1,000 selected')).toHaveAttribute('aria-live', 'polite');
  });

  it('leaves Select all out when the page cannot do it', () => {
    render(<SelectionBar count={2} actionLabel="Delete" onAction={() => {}} onClear={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Select all' })).toBeNull();
  });

  it('fills no red button, because the act still asks first, and fills an act that removes nothing', () => {
    const { rerender } = render(<SelectionBar count={2} actionLabel="Delete" onAction={() => {}} onClear={() => {}} />);
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('text-text-danger');
    expect(screen.getByRole('button', { name: 'Delete' }).className).not.toMatch(/(?<!:)bg-accent/);
    rerender(<SelectionBar count={2} actionLabel="Shift times" tone="plain" onAction={() => {}} onClear={() => {}} />);
    expect(screen.getByRole('button', { name: 'Shift times' })).toHaveClass('bg-accent-aqua');
  });

  it('is a whole box with a gap above it at every width, because it ends below a short list', () => {
    render(<SelectionBar count={1} actionLabel="Delete" onAction={() => {}} onClear={() => {}} />);
    const bar = screen.getByRole('region', { name: 'Selection' });
    expect(bar).toHaveClass('mt-4', 'rounded-xl', 'border');
    expect(bar.className).not.toMatch(/:(-?bottom|rounded|border|-m)/);
  });

  it('keeps the selection while the act runs', () => {
    render(<SelectionBar count={2} actionLabel="Delete" busy onAction={() => {}} onAll={() => {}} onClear={() => {}} />);
    expect(screen.getByRole('button', { name: 'Working…' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear the selection' })).toBeDisabled();
  });
});
