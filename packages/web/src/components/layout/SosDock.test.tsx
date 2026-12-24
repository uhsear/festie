import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SosEntry } from '@festie/shared/types';

let user: { id: string } | null = { id: 'me' };
let crew: { id: string } | null = { id: 'c1' };
let crews: { id: string }[] = [];
let entries: SosEntry[] = [];
const useActiveCrew = vi.fn();
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (selector: (s: { user: typeof user }) => unknown) => selector({ user }),
  useCrewStore: (selector: (s: { activeCrew: typeof crew; crews: typeof crews }) => unknown) => selector({ activeCrew: crew, crews }),
}));
vi.mock('@festie/shared/hooks', () => ({ useActiveSos: () => entries, useActiveCrew: () => useActiveCrew() }));
// The uncontrolled field stands in for the typed message: it keeps its text only if the button is never remounted.
vi.mock('../crew/SosRaiseButton', () => ({
  default: ({ crewId, alerting }: { crewId: string; alerting?: boolean }) => (
    <>
      <button data-testid="sos-raise" data-alerting={String(!!alerting)}>
        {crewId}
      </button>
      <input aria-label="message" />
    </>
  ),
}));

import SosDock from './SosDock';

const sos = (userId: string): SosEntry => ({ crewId: 'c1', userId, username: userId, raisedAt: '2026-06-12T21:00:00Z' });

// The shell renders both slots beside the dock (Header and BottomNav).
const Shell = () => (
  <>
    <div data-testid="top" id="sos-slot-top" />
    <div data-testid="bar" id="sos-slot-bar" />
    <SosDock />
  </>
);

describe('SosDock', () => {
  const originalMatchMedia = window.matchMedia;
  let wide = false;
  let listeners: (() => void)[] = [];
  const setWide = (next: boolean) =>
    act(() => {
      wide = next;
      listeners.forEach((fn) => fn());
    });

  beforeEach(() => {
    user = { id: 'me' };
    crew = { id: 'c1' };
    crews = [];
    useActiveCrew.mockClear();
    entries = [];
    wide = false;
    listeners = [];
    window.matchMedia = ((query: string) => ({
      matches: query === '(min-width: 64rem)' && wide,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: (_: string, fn: () => void) => (listeners = listeners.filter((l) => l !== fn)),
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('mounts one SOS control for a signed-in crew member', () => {
    render(<Shell />);
    expect(screen.getAllByTestId('sos-raise')).toHaveLength(1);
    expect(screen.getByTestId('sos-raise')).toHaveTextContent('c1');
    expect(screen.getByTestId('sos-raise')).toHaveAttribute('data-alerting', 'false');
  });

  it('puts the control (and its hint) inside a labelled landmark', () => {
    render(<Shell />);
    expect(within(screen.getByRole('region', { name: 'SOS' })).getByTestId('sos-raise')).toBeInTheDocument();
  });

  it('rings while a crewmate has an SOS up', () => {
    entries = [sos('dani')];
    render(<Shell />);
    expect(screen.getByTestId('sos-raise')).toHaveAttribute('data-alerting', 'true');
  });

  it('sits in the bottom bar below lg and in the header from lg', () => {
    const { unmount } = render(<Shell />);
    expect(within(screen.getByTestId('bar')).getByTestId('sos-raise')).toBeInTheDocument();
    expect(screen.getByTestId('top')).toBeEmptyDOMElement();
    unmount();
    wide = true;
    render(<Shell />);
    expect(within(screen.getByTestId('top')).getByTestId('sos-raise')).toBeInTheDocument();
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });

  it('moves across lg and back without a remount, so an open dialog and its text survive', async () => {
    render(<Shell />);
    const button = screen.getByTestId('sos-raise');
    await userEvent.type(screen.getByLabelText('message'), 'By the gate');
    for (const [next, slot, other] of [[true, 'top', 'bar'], [false, 'bar', 'top']] as const) {
      setWide(next);
      expect(within(screen.getByTestId(slot)).getByTestId('sos-raise')).toBe(button);
      expect(screen.getByTestId(other)).toBeEmptyDOMElement();
      expect(screen.getByLabelText('message')).toHaveValue('By the gate');
    }
  });

  it('hides while your own SOS is active (a second raise would 429) and leaves its slot empty', () => {
    const { rerender } = render(<Shell />);
    expect(screen.getByTestId('bar')).not.toBeEmptyDOMElement();
    entries = [sos('me')];
    rerender(<Shell />);
    expect(screen.queryByTestId('sos-raise')).not.toBeInTheDocument();
    // An empty host left behind would defeat the slot's empty:hidden and keep a blank in the bar.
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });

  it('opens a crew when the user has one but none is open, so SOS does not wait for a visit to Picks', () => {
    crew = null;
    crews = [{ id: 'other-festival' }];
    const { rerender } = render(<Shell />);
    expect(useActiveCrew).toHaveBeenCalled();
    crew = { id: 'other-festival' };
    useActiveCrew.mockClear();
    rerender(<Shell />);
    expect(screen.getByTestId('sos-raise')).toHaveTextContent('other-festival');
    // An open crew, also a saved one, costs no extra request.
    expect(useActiveCrew).not.toHaveBeenCalled();
  });

  it('hides for a guest and for a user with no open crew', () => {
    user = null;
    const { unmount } = render(<Shell />);
    expect(screen.queryByTestId('sos-raise')).not.toBeInTheDocument();
    unmount();
    user = { id: 'me' };
    crew = null;
    render(<Shell />);
    expect(screen.queryByTestId('sos-raise')).not.toBeInTheDocument();
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });
});
