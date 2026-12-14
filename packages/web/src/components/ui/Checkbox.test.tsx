import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Checkbox from './Checkbox';

describe('Checkbox', () => {
  it('names the input from the label and reports changes', async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Allow more" description="Hint" checked={false} onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: /Allow more/ });
    expect(box.className).toContain('h-6');
    await userEvent.click(screen.getByText('Allow more'));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled and forwards input attributes', async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Nope" checked={false} disabled aria-describedby="note" onChange={onChange} />);
    const box = screen.getByRole('checkbox');
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute('aria-describedby', 'note');
    await userEvent.click(box);
    expect(onChange).not.toHaveBeenCalled();
  });
});
