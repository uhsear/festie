import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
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

  it('closes when the keyboard moves the focus away, and leaves it there', async () => {
    render(
      <>
        <PickMark name="Kilo" current="maybe" onPick={vi.fn()} />
        <PickMark name="Papa" current={null} onPick={vi.fn()} />
      </>,
    );
    screen.getByRole('button', { name: /^Kilo/ }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Pick for Kilo' })).toBeInTheDocument();
    await userEvent.tab();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick Papa' })).toHaveFocus();
  });

  describe('the second half of a double click', () => {
    // jsdom stamps events with the wall clock and a browser with performance.now(), so the test stamps them itself.
    const stamp = (event: Event, ms: number) => Object.defineProperty(event, 'timeStamp', { value: ms });
    /** One press of a mouse or a finger. Returns whether its mousedown may move the focus. */
    const press = (el: Element, ms: number) => {
      fireEvent(el, stamp(createEvent.pointerDown(el), ms));
      const mayFocus = fireEvent.mouseDown(el, { detail: 1 });
      // A long press ends late, but it was aimed when it began.
      fireEvent(el, stamp(createEvent.click(el, { detail: 1 }), ms + 500));
      return mayFocus;
    };
    const setup = () => {
      const onPick = vi.fn();
      const onRow = vi.fn();
      render(
        <>
          <button type="button" onClick={onRow}>
            Row
          </button>
          <PickMark name="Kilo" current="want-to-see" onPick={onPick} />
        </>,
      );
      const before = performance.now();
      fireEvent.click(screen.getByRole('button', { name: /^Kilo/ }), { detail: 1 });
      return { onPick, onRow, before, after: performance.now() };
    };
    const maybe = () => screen.getByRole('button', { name: 'Maybe: Kilo' });

    it('does not reach the pill that now stands there', () => {
      const { onPick, before, after } = setup();
      expect(press(maybe(), before + 250)).toBe(false);
      expect(onPick).not.toHaveBeenCalled();
      expect(screen.getByRole('group')).toBeInTheDocument();
      press(maybe(), after + 300);
      expect(onPick).toHaveBeenCalledExactlyOnceWith('maybe');
    });

    it('does not open the row that now lies there, and keeps the pills open', () => {
      const { onRow, before, after } = setup();
      const row = screen.getByRole('button', { name: 'Row' });
      press(row, before + 250);
      expect(onRow).not.toHaveBeenCalled();
      expect(screen.getByRole('group')).toBeInTheDocument();
      press(row, after + 300);
      expect(onRow).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('group')).not.toBeInTheDocument();
    });

    it('ends with its click: a click without a press of its own, from a screen reader, acts', () => {
      const { onPick, before } = setup();
      press(maybe(), before + 100);
      fireEvent.click(maybe(), { detail: 1 });
      expect(onPick).toHaveBeenCalledExactlyOnceWith('maybe');
    });

    it('ends with a scroll too', () => {
      const { onPick, before } = setup();
      fireEvent(maybe(), stamp(createEvent.pointerDown(maybe()), before + 100));
      fireEvent.pointerCancel(maybe());
      fireEvent.click(maybe(), { detail: 1 });
      expect(onPick).toHaveBeenCalledExactlyOnceWith('maybe');
    });

    it('does not hold up a key press', () => {
      const { onPick, before } = setup();
      press(maybe(), before + 100);
      fireEvent.click(maybe(), { detail: 0 });
      expect(onPick).toHaveBeenCalledExactlyOnceWith('maybe');
    });
  });

  it('stays open when the tap is on the ground between the three', async () => {
    render(<PickMark name="Kilo" current="must" onPick={vi.fn()} />);
    await userEvent.click(screen.getByRole('button'));
    await userEvent.click(screen.getByRole('group'));
    expect(screen.getByRole('group')).toBeInTheDocument();
  });

  it('closes when a screen reader moves the focus away after a tap that left the three open', async () => {
    render(
      <>
        <PickMark name="Kilo" current="must" onPick={vi.fn()} />
        <button type="button">Other</button>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Kilo/ }));
    await userEvent.click(screen.getByRole('group'));
    // No key and no press comes with it, so only the click before can have ended the press.
    act(() => screen.getByRole('button', { name: 'Other' }).focus());
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('closes on the click of a press elsewhere, not while the press is down', async () => {
    render(
      <>
        <PickMark name="Kilo" current="must" onPick={vi.fn()} />
        <PickMark name="Papa" current={null} onPick={vi.fn()} />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Kilo/ }));
    const papa = screen.getByRole('button', { name: 'Pick Papa' });
    // One pointer for both halves of the press. The clock of jsdom is past the first 300 ms.
    const user = userEvent.setup();
    await user.pointer({ keys: '[MouseLeft>]', target: papa });
    expect(papa).toHaveFocus();
    expect(screen.getByRole('group', { name: 'Pick for Kilo' })).toBeInTheDocument();
    await user.pointer({ keys: '[/MouseLeft]', target: papa });
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Pick for Papa' })).toBeInTheDocument();
  });

  it('stays open while a finger that lands elsewhere scrolls, and a key still closes it after that', async () => {
    render(
      <>
        <PickMark name="Kilo" current="maybe" onPick={vi.fn()} />
        <button type="button">Other</button>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Kilo/ }));
    const other = screen.getByRole('button', { name: 'Other' });
    fireEvent.pointerDown(other, { pointerType: 'touch' });
    fireEvent.pointerCancel(other, { pointerType: 'touch' });
    expect(screen.getByRole('group')).toBeInTheDocument();
    await userEvent.tab();
    expect(other).toHaveFocus();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('ignores the repeats of a held Enter, on the sign and on the pills', async () => {
    render(<PickMark name="Kilo" current="must" onPick={vi.fn()} />);
    // fireEvent returns false for an event that was stopped: the browser then sends no click.
    const enter = (repeat: boolean) => fireEvent.keyDown(document.activeElement!, { key: 'Enter', repeat });
    screen.getByRole('button').focus();
    expect([enter(false), enter(true)]).toEqual([true, false]);
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button', { name: 'Must See: Kilo' })).toHaveFocus();
    expect([enter(true), enter(false)]).toEqual([false, true]);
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
