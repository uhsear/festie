import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Priority } from '@festie/shared/types';

const popPickMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/flip', () => ({ popPick: popPickMock }));

import SetPickControl from './SetPickControl';

const setPointer = (touchFirst: boolean) =>
  vi.mocked(window.matchMedia).mockImplementation(
    (query: string) =>
      ({ matches: touchFirst && query.includes('pointer: coarse'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList,
  );

describe('SetPickControl accessible names', () => {
  afterEach(() => setPointer(false));

  it('a fine pointer exposes every priority as "<Priority>: <artist>", picked or not', () => {
    setPointer(false);
    const { unmount } = render(<SetPickControl artistName="Alpha" myPick={null} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Must See: Alpha/ })).toHaveAttribute('aria-pressed', 'false');
    unmount();
    render(<SetPickControl artistName="Alpha" myPick="must" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Must See: Alpha/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a touch device names the collapsed control after the artist and the current priority', () => {
    setPointer(true);
    const { unmount } = render(<SetPickControl artistName="Alpha" myPick="must" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Must See: Alpha. Change priority' })).toHaveAttribute('aria-expanded', 'false');
    unmount();
    render(<SetPickControl artistName="Alpha" myPick="want-to-see" syncState="queued" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Want to See: Alpha \(saved on this device, will sync\)\. Change priority$/ })).toBeInTheDocument();
  });

  it('a past festival shows a pick as a plain label, and nothing without a pick', () => {
    for (const touchFirst of [false, true]) {
      setPointer(touchFirst);
      const { unmount } = render(<SetPickControl artistName="Alpha" myPick="must" readOnly onSelect={vi.fn()} />);
      expect(screen.getByText('Must See: Alpha')).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
      unmount();
      const none = render(<SetPickControl artistName="Alpha" myPick={null} readOnly onSelect={vi.fn()} />);
      expect(none.container).toBeEmptyDOMElement();
      none.unmount();
    }
  });

  it('an unpicked touch control says what a tap does, and the next tap exposes "Must See: <artist>"', async () => {
    setPointer(true);
    render(<SetPickControl artistName="Alpha" myPick={null} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Must See: / })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    expect(screen.getByRole('button', { name: 'Must See: Alpha' })).toBeInTheDocument();
  });
});

describe('SetPickControl on a touch device', () => {
  beforeEach(() => setPointer(true));
  afterEach(() => setPointer(false));
  const trio = () => screen.queryByRole('group', { name: 'Priority for Alpha' });
  const setup = (myPick: Priority | null) => {
    const onSelect = vi.fn();
    render(
      <>
        <SetPickControl artistName="Alpha" myPick={myPick} onSelect={onSelect} />
        <button type="button">Elsewhere</button>
      </>,
    );
    return onSelect;
  };

  it('a tap opens the three in place, the next tap picks and closes', async () => {
    const onSelect = setup(null);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    expect(trio()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Maybe: Alpha' }));
    expect(onSelect.mock.calls).toEqual([['maybe', false]]);
    expect(trio()).toBeNull();
  });

  it('puts the focus on the chosen one, and a tap on it clears the pick', async () => {
    const onSelect = setup('maybe');
    await userEvent.click(screen.getByRole('button', { name: 'Maybe: Alpha. Change priority' }));
    const maybe = screen.getByRole('button', { name: 'Maybe: Alpha' });
    expect(maybe).toHaveFocus();
    await userEvent.click(maybe);
    expect(onSelect.mock.calls).toEqual([['maybe', true]]);
    expect(trio()).toBeNull();
  });

  it('Escape closes it and gives the focus back, a tap elsewhere closes it and picks nothing', async () => {
    const onSelect = setup(null);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    await userEvent.keyboard('{Escape}');
    expect(trio()).toBeNull();
    expect(screen.getByRole('button', { name: 'Pick Alpha' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(trio()).toBeNull();
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes for the Pick of another card, which stops its own click', async () => {
    setup(null);
    render(<SetPickControl artistName="Beta" myPick={null} onSelect={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pick Beta' }));
    expect(trio()).toBeNull();
    expect(screen.getByRole('group', { name: 'Priority for Beta' })).toBeInTheDocument();
  });

  it('stays open while a finger that lands outside scrolls the page', async () => {
    setup(null);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    const outside = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.pointerDown(outside, { pointerType: 'touch' });
    fireEvent.pointerCancel(outside, { pointerType: 'touch' });
    expect(trio()).toBeInTheDocument();
  });
});

describe('SetPickControl click right after hover reveals the trio', () => {
  const at = (event: Event, timeStamp: number) => Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  const enter = (timeStamp: number, pointerType = 'mouse') => {
    const card = screen.getByTestId('card');
    const event = at(createEvent.pointerEnter(card), timeStamp);
    fireEvent(card, Object.defineProperty(event, 'pointerType', { value: pointerType }));
  };
  const click = (name: string, timeStamp: number, detail = 1) => {
    const button = screen.getByRole('button', { name });
    fireEvent(button, at(createEvent.click(button, { detail }), timeStamp));
  };
  const setup = (myPick: Priority | null = null) => {
    const onSelect = vi.fn();
    render(
      <div className="set-card" data-testid="card" tabIndex={-1}>
        <SetPickControl artistName="Alpha" myPick={myPick} onSelect={onSelect} />
      </div>,
    );
    return onSelect;
  };

  it.each([null, 'want-to-see'] as const)('saves nothing on an early mouse click (pick %s), and the next click saves', (pick) => {
    const onSelect = setup(pick);
    enter(1000);
    click('Must See: Alpha', 1299);
    expect(onSelect).not.toHaveBeenCalled();
    click('Must See: Alpha', 1310);
    expect(onSelect.mock.calls).toEqual([['must', false]]);
  });

  it('saves a mouse click once the trio has been readable', () => {
    const onSelect = setup();
    enter(1000);
    click('Must See: Alpha', 1300);
    expect(onSelect.mock.calls).toEqual([['must', false]]);
  });

  it('clears the visible pick at once', () => {
    const onSelect = setup('want-to-see');
    enter(1000);
    click('Want to See: Alpha', 1050);
    expect(onSelect.mock.calls).toEqual([['want-to-see', true]]);
  });

  it('never delays a key press, a touch, or a trio that focus had already opened', () => {
    const onSelect = setup();
    enter(1000);
    click('Must See: Alpha', 1050, 0);
    enter(2000, 'touch');
    click('Want to See: Alpha', 2050);
    screen.getByRole('button', { name: 'Maybe: Alpha' }).focus();
    enter(3000);
    click('Maybe: Alpha', 3050);
    expect(onSelect.mock.calls).toEqual([['must', false], ['want-to-see', false], ['maybe', false]]);
  });
});

describe('SetPickControl pick motion', () => {
  beforeEach(() => popPickMock.mockClear());
  afterEach(() => setPointer(false));

  /** Picks like SetCard: the pick shows at once, before its save ends. */
  function SavingHost({ initial = null }: { initial?: Priority | null }) {
    const [pick, setPick] = useState<Priority | null>(initial);
    const [saving, setSaving] = useState(false);
    return (
      <SetPickControl
        artistName="Alpha"
        myPick={pick}
        syncState={saving ? 'saving' : null}
        saving={saving}
        onSelect={(p, active) => {
          setPick(active ? null : p);
          setSaving(!active);
        }}
      />
    );
  }

  it('sends the chip home from the pressed button, and the chip takes focus and taps during the save', async () => {
    setPointer(true);
    render(<SavingHost />);
    await userEvent.click(screen.getByRole('button', { name: 'Pick Alpha' }));
    const maybe = screen.getByRole('button', { name: 'Maybe: Alpha' });
    const from = new DOMRect(220, 100, 80, 48);
    maybe.getBoundingClientRect = () => from;
    await userEvent.click(maybe);
    const chip = screen.getByRole('button', { name: 'Maybe: Alpha (saving). Change priority' });
    expect(popPickMock.mock.calls).toEqual([[chip, from]]);
    expect(chip).toHaveFocus();
    await userEvent.click(chip);
    expect(screen.getByRole('group', { name: 'Priority for Alpha' })).toBeInTheDocument();
  });

  it('pops the pressed button in place for a fine pointer', async () => {
    render(<SavingHost />);
    const must = screen.getByRole('button', { name: 'Must See: Alpha' });
    expect(must.className).toContain('hover:bg-');
    await userEvent.click(must);
    expect(popPickMock.mock.calls).toEqual([[must]]);
    // The mouse is still on it: a hover fill would cover the colour of the pick.
    expect(must.className).not.toContain('hover:bg-');
  });

  it.each([true, false])('does not pop when a pick is cleared (touch %s)', async (touchFirst) => {
    setPointer(touchFirst);
    render(<SavingHost initial="must" />);
    if (touchFirst) await userEvent.click(screen.getByRole('button', { name: 'Must See: Alpha. Change priority' }));
    await userEvent.click(screen.getByRole('button', { name: 'Must See: Alpha' }));
    expect(popPickMock).not.toHaveBeenCalled();
  });

  it('takes the save clock out of the layout, so the control keeps its size', () => {
    setPointer(true);
    render(<SetPickControl artistName="Alpha" myPick="must" syncState="saving" onSelect={vi.fn()} />);
    expect(screen.getByTestId('pick-pending-clock')).toHaveClass('absolute', 'delay-400');
  });
});
