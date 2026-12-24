import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
