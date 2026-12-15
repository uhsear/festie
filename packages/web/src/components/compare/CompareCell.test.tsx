import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CompareCell from './CompareCell';

// CompareCell renders a <td>, so we need a <table> wrapper.
function renderInTable(ui: React.ReactElement) {
  return render(
    <table>
      <tbody>
        <tr>{ui}</tr>
      </tbody>
    </table>,
  );
}

describe('CompareCell', () => {
  it('draws the row divider on the cell', () => {
    renderInTable(<CompareCell priority="must" />);
    expect(screen.getByRole('cell')).toHaveClass('border-t');
  });

  it('moves focus to the pick pill after Add lands', () => {
    const onAdd = vi.fn();
    const { rerender } = renderInTable(<CompareCell priority={undefined} onAdd={onAdd} label="Add X" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add X' }));
    rerender(
      <table>
        <tbody>
          <tr>
            <CompareCell priority="must" />
          </tr>
        </tbody>
      </table>,
    );
    expect(screen.getByText('Must')).toHaveFocus();
  });

  it('renders "Must" label for must priority', () => {
    renderInTable(<CompareCell priority="must" />);
    expect(screen.getByText('Must')).toBeInTheDocument();
  });

  it('draws the Must pill as a coral outline, never a coral fill', () => {
    renderInTable(<CompareCell priority="must" />);
    const pill = screen.getByText('Must');
    expect(pill.style.background).not.toContain('coral');
    expect(pill.style.color).toBe('var(--color-text-primary)');
    expect(pill.style.boxShadow).toContain('var(--color-priority-must)');
  });

  it('renders "Want" label for want-to-see priority', () => {
    renderInTable(<CompareCell priority="want-to-see" />);
    expect(screen.getByText('Want')).toBeInTheDocument();
  });

  it('renders "Maybe" label for maybe priority', () => {
    renderInTable(<CompareCell priority="maybe" />);
    expect(screen.getByText('Maybe')).toBeInTheDocument();
  });

  it('renders dash when no priority', () => {
    renderInTable(<CompareCell priority={undefined} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders as a td element', () => {
    const { container } = renderInTable(<CompareCell priority="must" />);
    expect(container.querySelector('td')).toBeInTheDocument();
  });

  it('applies inline styles for priority colors', () => {
    renderInTable(<CompareCell priority="must" />);
    const span = screen.getByText('Must');
    expect(span.style.background).toBeTruthy();
    expect(span.style.color).toBeTruthy();
  });

  it('renders an Add button with the label when onAdd is set and no priority', () => {
    const onAdd = vi.fn();
    renderInTable(<CompareCell priority={undefined} onAdd={onAdd} label="Add X to my picks" />);
    screen.getByRole('button', { name: 'Add X to my picks' }).click();
    expect(onAdd).toHaveBeenCalled();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });

  it('states "No pick" for screen readers on an empty cell', () => {
    renderInTable(<CompareCell priority={undefined} />);
    expect(screen.getByText('No pick')).toHaveClass('sr-only');
  });

  it('moves focus to the new badge after Add lands, so the keyboard user keeps their place', () => {
    const onAdd = vi.fn();
    const ui = (priority?: 'must') => (
      <table>
        <tbody>
          <tr>
            <CompareCell priority={priority} onAdd={onAdd} label="Add X to my picks" />
          </tr>
        </tbody>
      </table>
    );
    const { rerender } = render(ui());
    fireEvent.click(screen.getByRole('button', { name: 'Add X to my picks' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    rerender(ui('must'));
    expect(screen.getByText('Must')).toHaveFocus();
  });

  it('does not steal focus when a pick arrives from elsewhere', () => {
    const { rerender } = render(<table><tbody><tr><CompareCell priority={undefined} /></tr></tbody></table>);
    rerender(<table><tbody><tr><CompareCell priority="must" /></tr></tbody></table>);
    expect(screen.getByText('Must')).not.toHaveFocus();
  });

  it('does not steal focus after a failed save when the pick arrives later', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('offline'));
    const ui = (priority?: 'must') => (
      <table>
        <tbody>
          <tr>
            <CompareCell priority={priority} onAdd={onAdd} label="Add X to my picks" />
          </tr>
        </tbody>
      </table>
    );
    const { rerender } = render(ui());
    fireEvent.click(screen.getByRole('button', { name: 'Add X to my picks' }));
    await Promise.resolve();
    await Promise.resolve();
    rerender(ui('must'));
    expect(screen.getByText('Must')).not.toHaveFocus();
  });
});
