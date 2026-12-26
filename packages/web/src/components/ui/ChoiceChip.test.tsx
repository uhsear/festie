import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChoiceChip from './ChoiceChip';
import RovingGroup from './RovingGroup';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, search: _search, ...rest }: Record<string, unknown>) => (
    <a href={to as string} {...rest}>
      {children as React.ReactNode}
    </a>
  ),
}));

const TINT = ['bg-bg-chosen', 'text-text-chosen', 'border-accent-aqua'];

describe('ChoiceChip role and state', () => {
  it('one: a radio that reports a new choice only', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<ChoiceChip kind="one" label="4 hours" chosen={false} onChange={onChange} />);
    const chip = screen.getByRole('radio', { name: '4 hours' });
    expect(chip).not.toBeChecked();
    expect(chip).not.toHaveClass('bg-bg-chosen');
    await userEvent.click(chip);
    expect(onChange.mock.calls).toEqual([[true]]);
    rerender(<ChoiceChip kind="one" label="4 hours" chosen onChange={onChange} />);
    expect(chip).toBeChecked();
    expect(chip).toHaveClass(...TINT);
    await userEvent.click(chip);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('one, clearable: a second tap takes the answer back', async () => {
    const onChange = vi.fn();
    render(<ChoiceChip kind="one" clearable label="Going" chosen onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Going' }));
    expect(onChange.mock.calls).toEqual([[false]]);
  });

  it('many: a pressed button with a check, that turns on and off', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<ChoiceChip kind="many" label="Tents" chosen={false} onChange={onChange} />);
    const chip = screen.getByRole('button', { name: 'Tents' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    expect(chip.querySelector('svg')).toBeNull();
    await userEvent.click(chip);
    rerender(<ChoiceChip kind="many" label="Tents" chosen onChange={onChange} />);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(chip.querySelector('svg')).toBeInTheDocument();
    expect(chip).toHaveClass(...TINT);
    await userEvent.click(chip);
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('link: a link that says where you are', () => {
    const { rerender } = render(<ChoiceChip kind="link" to="/picks" label="Picks" chosen={false} />);
    const chip = screen.getByRole('link', { name: 'Picks' });
    expect(chip).toHaveAttribute('href', '/picks');
    expect(chip).not.toHaveAttribute('aria-current');
    rerender(<ChoiceChip kind="link" to="/picks" label="Picks" chosen />);
    expect(chip).toHaveAttribute('aria-current', 'page');
    expect(chip).toHaveClass(...TINT);
  });

  it('disabled: ignores a tap', async () => {
    const onChange = vi.fn();
    render(<ChoiceChip kind="many" label="Tents" chosen={false} disabled onChange={onChange} />);
    const chip = screen.getByRole('button', { name: 'Tents' });
    expect(chip).toBeDisabled();
    await userEvent.click(chip);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the colour bar, the patch and the sign out of the name, and the second line in it', () => {
    render(<ChoiceChip kind="many" label="Fri" second="Dec 25" rail="red" patch="blue" sign={<svg aria-label="sign" />} chosen={false} onChange={() => {}} />);
    expect(screen.getByRole('button').textContent).toBe('FriDec 25');
    expect(screen.queryByLabelText('sign')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('ChoiceChip sign', () => {
  it('stands before the words at 16px, chosen or not, and only when there is one', () => {
    const { rerender } = render(<ChoiceChip kind="one" label="Water" sign={<svg data-testid="sign" />} chosen={false} onChange={() => {}} />);
    for (const chosen of [false, true]) {
      rerender(<ChoiceChip kind="one" label="Water" sign={<svg data-testid="sign" />} chosen={chosen} onChange={() => {}} />);
      const box = screen.getByTestId('sign').parentElement!;
      expect(box).toHaveClass('[&_svg]:size-4', 'shrink-0');
      expect(box).toHaveAttribute('aria-hidden', 'true');
      expect(box.nextElementSibling).toHaveTextContent('Water');
    }
    rerender(<ChoiceChip kind="one" label="Water" chosen onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: 'Water' }).children).toHaveLength(1);
  });
});

describe('ChoiceChip in a radio group', () => {
  function Days() {
    const [day, setDay] = useState<string | null>(null);
    return (
      <RovingGroup itemRole="radio" role="radiogroup" aria-label="Going?">
        {['Yes', 'Maybe', 'No'].map((d) => (
          <ChoiceChip key={d} kind="one" clearable label={d} chosen={day === d} disabled={d === 'Maybe'} onChange={(on) => setDay(on ? d : null)} />
        ))}
      </RovingGroup>
    );
  }

  it('can be reached and answered with the keyboard while there is no answer, and skips a disabled chip', async () => {
    const user = userEvent.setup();
    render(<Days />);
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Yes' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'No' })).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
    // The end of the row is the item in focus: the key must not take its answer back.
    await user.keyboard('{End}');
    expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
    await user.keyboard(' ');
    expect(screen.getByRole('radio', { name: 'No' })).not.toBeChecked();
  });
});
