import { describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { setRowWords } from '@festie/shared/utils/dayRows';
import SetRow from './SetRow';

const kilo = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '18:00', endTime: '18:45' });
const words = setRowWords(kilo, { stageName: 'Main Stage', locale: 'en-US' });
const clash = { otherName: 'Papa', overlapMinutes: 40, more: 1, tight: false };

describe('SetRow', () => {
  it('opens the set from the row, and its label says everything the row shows', async () => {
    const onOpen = vi.fn();
    render(
      <SetRow words={words} onOpen={onOpen} clash={clash} pick={{ current: 'want-to-see', onPick: vi.fn() }} childrenSpoken="Sam goes too">
        Sam goes too
      </SetRow>,
    );
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Kilo, 6:00 PM to 6:45 PM, Main Stage, your pick: Want, 40 min clash with Papa and 1 more, Sam goes too',
      }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('6–6:45 PM, Main Stage')).toBeInTheDocument();
    expect(screen.getByText('40 min clash with Papa and 1 more')).toBeInTheDocument();
  });

  it('does not open the set from the pick at its end, open or closed', async () => {
    const onOpen = vi.fn();
    const onPick = vi.fn();
    render(<SetRow words={words} onOpen={onOpen} pick={{ current: null, onPick }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Kilo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Must See: Kilo' }));
    expect(onPick).toHaveBeenCalledWith('must');
    expect(onOpen).not.toHaveBeenCalled();
  });

  describe('right after the pills of another row closed', () => {
    // jsdom stamps events with the wall clock and a browser with performance.now(), so the test stamps them itself.
    const press = (el: Element, ms: number, detail = 1) => {
      const down = createEvent.pointerDown(el);
      Object.defineProperty(down, 'timeStamp', { value: ms });
      fireEvent(el, down);
      const mayFocus = fireEvent.mouseDown(el, { detail });
      fireEvent.click(el, { detail });
      return mayFocus;
    };
    const papa = setRowWords(makeFestivalSet({ artist: 'Papa', artists: [{ name: 'Papa' }] }));
    const row = () => screen.getByRole('button', { name: /^Papa/ });
    const setup = async () => {
      const act = { open: vi.fn(), pick: vi.fn(), end: vi.fn(), below: vi.fn() };
      render(
        <>
          <SetRow words={words} onOpen={act.open} pick={{ current: null, onPick: act.pick }} />
          <SetRow words={papa} onOpen={act.open} end={<button type="button" onClick={act.end}>Saw it</button>} />
          <button type="button" onClick={act.below}>Below the list</button>
        </>,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Pick Kilo' }));
      return act;
    };

    it('ignores the second half of a double tap on a pill, on the row and on its end', async () => {
      const { open, pick, end } = await setup();
      const before = performance.now();
      press(screen.getByRole('button', { name: 'Maybe: Kilo' }), before + 1000);
      const after = performance.now();
      expect(pick).toHaveBeenCalledExactlyOnceWith('maybe');
      expect(press(row(), before + 299)).toBe(false);
      press(screen.getByRole('button', { name: 'Saw it' }), before + 299);
      expect(open).not.toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
      press(row(), after + 300);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('ignores it on a button below the list too', async () => {
      const { below } = await setup();
      const before = performance.now();
      press(screen.getByRole('button', { name: 'Maybe: Kilo' }), before + 1000);
      const after = performance.now();
      const button = screen.getByRole('button', { name: 'Below the list' });
      expect(press(button, before + 299)).toBe(false);
      expect(below).not.toHaveBeenCalled();
      press(button, after + 300);
      expect(below).toHaveBeenCalledTimes(1);
    });

    it('starts no guard for a key, also after a click that left the pills open', async () => {
      const { open } = await setup();
      await userEvent.click(screen.getByRole('group'));
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('group')).not.toBeInTheDocument();
      press(row(), performance.now());
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('opens one set for a double click on a row', async () => {
      const { open } = await setup();
      const before = performance.now();
      press(row(), before + 1000);
      expect(open).toHaveBeenCalledTimes(1);
      press(row(), before + 299);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('never holds up a key, and no press after a key closed them', async () => {
      const { open } = await setup();
      press(screen.getByRole('button', { name: 'Maybe: Kilo' }), performance.now() + 1000);
      press(row(), performance.now(), 0);
      expect(open).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('button', { name: 'Pick Kilo' }));
      await userEvent.keyboard('{Enter}');
      expect(screen.queryByRole('group')).not.toBeInTheDocument();
      press(row(), performance.now());
      expect(open).toHaveBeenCalledTimes(2);
    });
  });

  it('does not nest a control in the button of the row', () => {
    render(<SetRow words={words} onOpen={vi.fn()} end={<button type="button">Saw it</button>} />);
    for (const button of screen.getAllByRole('button')) expect(button.querySelector('button')).toBeNull();
  });

  it('is plain text to read without a place to open', () => {
    render(<SetRow words={words} pick={{ current: 'must' }} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Kilo').closest('[aria-hidden]')).toBeNull();
    expect(screen.getByText('Must')).toBeInTheDocument();
  });

  it('puts the sign after the name when another end stands there', () => {
    render(<SetRow words={words} pick={{ current: 'must' }} end={<span>15 min left</span>} />);
    expect(screen.getByText('15 min left')).toBeInTheDocument();
    expect(screen.getByText('Must')).toHaveClass('sr-only');
    expect(screen.getByText('Kilo').compareDocumentPosition(screen.getByText('Must')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has one sign and nothing at the end for a null end', () => {
    render(<SetRow words={words} onOpen={vi.fn()} pick={{ current: 'must', onPick: vi.fn() }} end={null} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByText('Must')).toHaveClass('sr-only');
    expect(screen.getByText('Kilo').compareDocumentPosition(screen.getByText('Must')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets a tap on words at the end, or on the failed line, through to the row, and gives a control its own', () => {
    // jsdom loads no Tailwind, so this holds the classes: the body lets every tap through, and only a control takes it back.
    const letsThrough = (el: Element) => el.closest('.pointer-events-none') !== null && el.closest('.pointer-events-auto') === null;
    const takesBack = (name: string) => screen.getByRole('button', { name }).parentElement!.closest('[class*="[&_:is(button,a,"][class*=":pointer-events-auto"]') !== null;
    const { rerender } = render(<SetRow words={words} onOpen={vi.fn()} end="15 min left" />);
    expect(letsThrough(screen.getByText('15 min left'))).toBe(true);
    rerender(<SetRow words={words} onOpen={vi.fn()} end={<button type="button">Saw it</button>} />);
    expect(takesBack('Saw it')).toBe(true);
    rerender(<SetRow words={words} onOpen={vi.fn()} pick={{ current: null, onPick: vi.fn(), sync: 'failed', onRetry: vi.fn() }} />);
    expect(letsThrough(screen.getByText(/Pick not saved/))).toBe(true);
    expect(takesBack('Try again')).toBe(true);
    expect(takesBack('Pick Kilo, not saved')).toBe(true);
  });

  it('offers to save a failed pick again', async () => {
    const onRetry = vi.fn();
    const onOpen = vi.fn();
    render(<SetRow words={words} onOpen={onOpen} pick={{ current: 'must', onPick: vi.fn(), sync: 'failed', onRetry }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Pick not saved.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows a set without a time or a stage as its name', () => {
    render(<SetRow words={setRowWords(makeFestivalSet({ artists: [{ name: 'Kilo' }], startTime: '', endTime: '' }))} onOpen={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Kilo' })).toBeInTheDocument();
  });
});
