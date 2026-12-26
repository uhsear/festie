import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import type { SosEntry, Stage } from '@festie/shared/types';

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: (selector: (s: { user: { id: string } }) => unknown) => selector({ user: { id: 'me' } }),
}));
let entries: SosEntry[] = [];
vi.mock('@festie/shared/hooks', () => ({ useActiveSos: () => entries, useLiveLocationCrewSync: () => {} }));

import SosBanner from './SosBanner';

describe('SosBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-12T21:04:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('renders nothing without an active SOS', () => {
    entries = [];
    const { container } = render(<SosBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names who and when, announces once, and opens the map on the newest raiser', () => {
    entries = [{ crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' }];
    render(<SosBanner />);
    expect(screen.getByRole('alert')).toHaveTextContent('Dani needs help');
    // The live region carries no clock, so the minute tick never re-announces.
    expect(screen.getByRole('alert')).not.toHaveTextContent('ago');
    const button = screen.getByRole('button', { name: /Dani needs help, SOS 4m ago/ });
    // Not dismissible: the only control opens the crew.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(button);
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/crew', search: { sos: 'dani' } });
  });

  it('stays on the festival map while that is open, unless the call is your own or has no position', () => {
    window.history.pushState({}, '', '/map');
    try {
      const dani = { crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' };
      const position = { lat: 1, lng: 2, capturedAt: '2026-06-12T21:00:00Z' };
      const { rerender } = render(<SosBanner />);
      const tapped = (entry: SosEntry) => {
        entries = [entry];
        rerender(<SosBanner />);
        fireEvent.click(screen.getByRole('button'));
        return mockNavigate.mock.lastCall![0];
      };
      expect(tapped({ ...dani, position })).toEqual({ to: '/map', search: { sos: 'dani' } });
      expect(tapped(dani)).toEqual({ to: '/crew', search: { sos: 'dani' } });
      expect(tapped({ ...dani, userId: 'me', position })).toEqual({ to: '/crew', search: { sos: 'me' } });
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('summarises several raisers', () => {
    entries = [
      { crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' },
      { crewId: 'c1', userId: 'sam', username: 'Sam', raisedAt: '2026-06-12T20:00:00Z' },
    ];
    render(<SosBanner />);
    expect(screen.getByRole('alert')).toHaveTextContent('Dani and 1 other need help');
  });

  it('announces a second SOS in a new alert, because an open dialog hides the first one', () => {
    const sam = { crewId: 'c1', userId: 'sam', username: 'Sam', raisedAt: '2026-06-12T20:00:00Z' };
    entries = [sam];
    const { rerender } = render(<SosBanner />);
    const first = screen.getByRole('alert');
    rerender(<SosBanner />);
    expect(screen.getByRole('alert')).toBe(first);
    entries = [{ crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' }, sam];
    rerender(<SosBanner />);
    const second = screen.getByRole('alert');
    expect(second).toHaveTextContent('Dani and 1 other need help');
    expect(second).not.toBe(first);
    // Not in the slot, which the dialog hid with all its content.
    expect(second.closest('[data-sos]')).toBeNull();
    // VoiceOver speaks an alert with aria-live twice.
    expect(second).not.toHaveAttribute('aria-live');
  });

  it('shows who has seen my own SOS', () => {
    entries = [
      {
        crewId: 'c1',
        userId: 'me',
        username: 'Me',
        raisedAt: '2026-06-12T21:00:00Z',
        seenBy: [
          { userId: 'a', username: 'A' },
          { userId: 'b', username: 'B' },
        ],
      },
    ];
    render(<SosBanner />);
    expect(screen.getByText(/Seen by A and B/)).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveAccessibleName(/Seen by A and B/);
  });

  it('offers the raiser their own SOS to clear, not the way to themselves', () => {
    entries = [{ crewId: 'c1', userId: 'me', username: 'Me', raisedAt: '2026-06-12T21:00:00Z' }];
    render(<SosBanner />);
    expect(screen.getByRole('button')).toHaveAccessibleName(/Open your SOS to clear it$/);
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.queryByText('Find')).toBeNull();
  });

  it('promises the map only for an SOS that has a position', () => {
    const dani = { crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' };
    entries = [dani];
    const { rerender } = render(<SosBanner />);
    expect(screen.getByRole('button')).toHaveAccessibleName(/Open crew to find them$/);
    entries = [{ ...dani, position: { lat: 1, lng: 2, capturedAt: '2026-06-12T21:00:00Z' } }];
    rerender(<SosBanner />);
    expect(screen.getByRole('button')).toHaveAccessibleName(/Open the map to find them$/);
  });

  it('says which stage they are by, and offers Guide me only with a position', () => {
    const dani = { crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' };
    useFestivalDataStore.setState({ stages: [{ id: 's1', name: 'Forest Stage', latitude: 28, longitude: -81 } as Stage] });
    entries = [{ ...dani, position: { lat: 28.0005, lng: -81, capturedAt: '2026-06-12T21:00:00Z' } }];
    const { rerender } = render(<SosBanner />);
    expect(screen.getByText('SOS 4m ago, by Forest Stage')).toBeInTheDocument();
    expect(screen.getByText('Guide me')).toBeInTheDocument();
    // The visible word is part of the spoken name, so voice control finds it.
    expect(screen.getByRole('button')).toHaveAccessibleName(/, by Forest Stage\. Guide me\./);
    entries = [dani];
    rerender(<SosBanner />);
    expect(screen.queryByText('Guide me')).toBeNull();
    expect(screen.getByText('Open Crew')).toBeInTheDocument();
    useFestivalDataStore.setState({ stages: [] });
  });

  it("shows no seen text on someone else's SOS", () => {
    entries = [{ crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' }];
    render(<SosBanner />);
    expect(screen.queryByText(/Seen by|Not seen yet/)).toBeNull();
  });

  describe('arrival', () => {
    const animate = vi.fn();
    const arrive = () => {
      entries = [{ crewId: 'c1', userId: 'dani', username: 'Dani', raisedAt: '2026-06-12T21:00:00Z' }];
    };
    beforeEach(() => {
      animate.mockClear();
      Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });
    });
    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
      Reflect.deleteProperty(window, 'matchMedia');
    });

    it('reserves its 48px slot from the first render, so compacting never moves the content below it', () => {
      arrive();
      render(<SosBanner />);
      const slot = screen.getByTestId('sos-banner');
      expect(slot).toHaveClass('h-12');
      expect(screen.getByRole('button').parentElement).toHaveClass('absolute');
      act(() => void vi.advanceTimersByTime(10_000));
      expect(slot).toHaveClass('h-12');
    });

    it('shrinks to a corner pill once the arrival flash is over, so the rows under it stay tappable', () => {
      arrive();
      render(<SosBanner />);
      const wrap = screen.getByRole('button').parentElement!;
      expect(wrap).toHaveClass('inset-x-0');
      act(() => void vi.advanceTimersByTime(10_000));
      expect(wrap).not.toHaveClass('inset-x-0');
      expect(wrap).toHaveClass('right-2');
      expect(screen.getByTestId('sos-banner')).toHaveClass('h-12');
    });

    it('shrinks at a tap, so it does not shout beside the call that the page now shows', () => {
      arrive();
      render(<SosBanner />);
      fireEvent.click(screen.getByRole('button'));
      expect(screen.getByRole('button').parentElement).toHaveClass('right-2');
    });

    it('shows the big card again for a second SOS after a tap made it small', () => {
      arrive();
      const { rerender } = render(<SosBanner />);
      fireEvent.click(screen.getByRole('button'));
      entries = [{ crewId: 'c1', userId: 'ben', username: 'Ben', raisedAt: '2026-06-12T21:03:00Z' }, ...entries];
      rerender(<SosBanner />);
      expect(screen.getByRole('button').parentElement).toHaveClass('inset-x-0');
    });

    it('cuts only a long name on the first card, never the rest of the sentence', () => {
      const long = 'Maximiliana-Alexandrina von Hohenberg-So';
      entries = [{ crewId: 'c1', userId: 'max', username: long, raisedAt: '2026-06-12T21:00:00Z' }];
      const { rerender } = render(<SosBanner />);
      expect(screen.getByText(long)).toHaveClass('line-clamp-2');
      expect(screen.getByText('needs help').closest('.line-clamp-2')).toBeNull();
      entries = [{ crewId: 'c1', userId: 'me', username: long, raisedAt: '2026-06-12T21:00:00Z' }];
      rerender(<SosBanner />);
      expect(screen.getAllByText('You sent an SOS').every((el) => !el.closest('.line-clamp-2'))).toBe(true);
    });

    it('cuts only a long name in the pill, so the count and the minutes stay readable', () => {
      const long = 'Maximiliana-Alexandrina von Hohenberg-So';
      entries = [
        { crewId: 'c1', userId: 'max', username: long, raisedAt: '2026-06-12T21:00:00Z' },
        { crewId: 'c1', userId: 'sam', username: 'Sam', raisedAt: '2026-06-12T20:00:00Z' },
      ];
      render(<SosBanner />);
      act(() => void vi.advanceTimersByTime(10_000));
      expect(screen.getByText(long)).toHaveClass('truncate');
      const rest = screen.getByText('and 1 other, 4 min');
      expect(rest.closest('.truncate')).toBeNull();
      expect(rest.parentElement).toHaveClass('flex-wrap');
    });

    it('flashes twice on arrival, once per new raiser, not on the minute tick', () => {
      arrive();
      render(<SosBanner />);
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.calls[0]![1]).toMatchObject({ iterations: 2 });
      act(() => void vi.advanceTimersByTime(60_000));
      expect(animate).toHaveBeenCalledTimes(1);
    });

    it('does not flash under reduced motion', () => {
      window.matchMedia = ((q: string) => ({
        matches: q.includes('reduce'),
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia;
      arrive();
      render(<SosBanner />);
      expect(screen.getByRole('button')).toBeInTheDocument();
      expect(animate).not.toHaveBeenCalled();
    });
  });
});
