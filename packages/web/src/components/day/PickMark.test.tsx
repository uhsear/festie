import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Priority } from '@festie/shared/types';
import PickMark from './PickMark';

const pressed = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-pressed'));

describe('PickMark', () => {
  it('opens the three in the same place, with the focus on the chosen one', async () => {
    render(<PickMark name="Kilo" current="want-to-see" onPick={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Kilo, your pick: Want. Change' }));
    expect(screen.getByRole('group', { name: 'Pick for Kilo' })).toBeInTheDocument();
    expect(pressed()).toEqual(['false', 'true', 'false']);
    expect(screen.getByRole('button', { name: 'Want to See: Kilo' })).toHaveFocus();
  });

  it('picks with the next tap, closes and gives the focus back', async () => {
    const onPick = vi.fn();
    function Row() {
      const [current, setCurrent] = useState<Priority | null>(null);
      return <PickMark name="Kilo" current={current} onPick={(p) => { onPick(p); setCurrent(p); }} />;
    }
    render(<Row />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Kilo' }));
    expect(screen.getByRole('button', { name: 'Must See: Kilo' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Maybe: Kilo' }));
    expect(onPick).toHaveBeenCalledWith('maybe');
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kilo, your pick: Maybe. Change' })).toHaveFocus();
  });

  it('takes the pick away with a tap on the chosen one', async () => {
    const onPick = vi.fn();
    render(<PickMark name="Kilo" current="must" onPick={onPick} />);
    await userEvent.click(screen.getByRole('button'));
    await userEvent.click(screen.getByRole('button', { name: 'Must See: Kilo' }));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it('closes on Escape and keeps that Escape from a sheet around it', async () => {
    const onPick = vi.fn();
    const sheet = vi.fn();
    document.addEventListener('keydown', sheet, true);
    render(<PickMark name="Kilo" current="must" onPick={onPick} />);
    await userEvent.click(screen.getByRole('button'));
    sheet.mockClear();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Kilo, your pick: Must. Change' })).toHaveFocus();
    expect(sheet).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(sheet).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', sheet, true);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('closes on a tap elsewhere and leaves the focus there', async () => {
    render(
      <>
        <PickMark name="Kilo" current="must" onPick={vi.fn()} />
        <button type="button">Other</button>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Kilo/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Other' }));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });

  it('stays open when the tap is on the ground between the three', async () => {
    render(<PickMark name="Kilo" current="must" onPick={vi.fn()} />);
    await userEvent.click(screen.getByRole('button'));
    fireEvent.pointerDown(screen.getByRole('group'));
    expect(screen.getByRole('group')).toBeInTheDocument();
  });

  it('shows and says that a pick waits for signal, or was not saved', () => {
    const { rerender } = render(<PickMark name="Kilo" current="must" onPick={vi.fn()} sync="queued" />);
    expect(screen.getByRole('button', { name: 'Kilo, your pick: Must, waiting to sync. Change' })).toBeInTheDocument();
    expect(screen.getByTestId('pick-waiting')).toBeInTheDocument();
    rerender(<PickMark name="Kilo" current="must" onPick={vi.fn()} sync="failed" />);
    expect(screen.getByRole('button', { name: 'Kilo, your pick: Must, not saved. Change' })).toBeInTheDocument();
    expect(screen.queryByTestId('pick-waiting')).not.toBeInTheDocument();
  });

  it('is only a sign with its word when there is nothing to change', () => {
    const { container, rerender } = render(<PickMark name="Kilo" current="must" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Must')).not.toHaveClass('sr-only');
    rerender(<PickMark name="Kilo" current="must" word={false} />);
    expect(screen.getByText('Must')).toHaveClass('sr-only');
    rerender(<PickMark name="Kilo" current={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
