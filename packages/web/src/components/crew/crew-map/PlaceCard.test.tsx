import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useFestivalUIStore } from '@festie/shared/stores/festivalUIStore';
import { placeShareText, type MapPlace } from '@festie/shared/utils';
import PlaceCard from './PlaceCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, onClick, ...rest }: { to: string; children: React.ReactNode; onClick?: () => void }) => (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault(); // jsdom cannot navigate
        onClick?.();
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const stage: MapPlace = {
  id: 's1',
  kind: 'stage',
  name: 'Mainstage',
  kindLabel: 'Stage',
  coord: { latitude: 28.5, longitude: -81.4 },
};
const self = { latitude: 28.5, longitude: -81.401 };

function renderCard(over: Partial<React.ComponentProps<typeof PlaceCard>> = {}) {
  const props = {
    place: stage,
    selfCoord: self,
    geoState: 'on' as const,
    onShowWay: vi.fn(),
    onSetMeetingPoint: vi.fn(),
    onLocate: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  render(<PlaceCard {...props} />);
  return props;
}

beforeEach(() => {
  // A metric device, whatever machine runs this.
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), locale: 'en-GB' };
  });
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PlaceCard on an ended festival', () => {
  beforeEach(() => {
    useFestivalDataStore.setState({
      currentFestival: { id: 'f1', archivedAt: '2026-12-01T00:00:00.000Z' } as never,
      stages: [{ id: 's1' }, { id: 's2' }] as never,
      sets: [{ id: 'a', stageId: 's1', dayIndex: 1 }] as never,
    });
    useFestivalUIStore.setState({ selectedDay: 0, onlyMine: true, searchQuery: 'x', activeGenres: ['house'], activeStages: [] });
  });
  afterEach(() =>
    act(() => {
      useFestivalDataStore.setState({ currentFestival: null, stages: [], sets: [] });
      useFestivalUIStore.setState({ selectedDay: 0, onlyMine: false, searchQuery: '', activeGenres: [], activeStages: [] });
    }),
  );

  it('offers only the sets of a stage, on a day it plays, with no other filter left', () => {
    renderCard();
    expect(screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Close']);
    expect(screen.queryByText('Stage')).toBeNull();
    expect(screen.queryByText(/walk/)).toBeNull();
    const link = screen.getByRole('link', { name: "See this stage's sets" });
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute('href', '/cards');
    fireEvent.click(link);
    expect(useFestivalUIStore.getState()).toMatchObject({
      selectedDay: 1, activeStages: ['s1'], onlyMine: false, searchQuery: '', activeGenres: [],
    });
  });

  it('leads a group of stages with no spot to the sets of all of them, and still says why it has no way', () => {
    useFestivalDataStore.setState({
      currentFestival: { id: 'f1' } as never,
      stages: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] as never,
    });
    renderCard({
      place: { ...stage, id: 'stages:s2', name: 'Basscon, Mutate', kindLabel: 'Exact locations not announced yet', isGroup: true, memberIds: ['s2', 's1'] },
    });
    expect(screen.getByText('Exact locations not announced yet')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: "See these stages' sets" });
    expect(link).toHaveFocus();
    fireEvent.click(link);
    expect(useFestivalUIStore.getState()).toMatchObject({ selectedDay: 1, activeStages: ['s2', 's1'], onlyMine: false });
  });

  it('is a name and a type for a place with no sets, and focuses Close', () => {
    renderCard({ place: { ...stage, id: 'aid', kind: 'amenity', name: 'First aid', kindLabel: 'Medical' } });
    expect(screen.getByText('Medical')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });
});

describe('PlaceCard', () => {
  it('shows the name, kind and walk line, and focuses Show the way', () => {
    renderCard();
    expect(screen.getByRole('dialog', { name: 'Mainstage' })).toBeInTheDocument();
    expect(screen.getByText('Stage')).toBeInTheDocument();
    expect(screen.getByText(/min walk · \d+ m/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show the way' })).toHaveFocus();
  });

  it('leaves out a type the name already says', () => {
    renderCard({ place: { ...stage, kind: 'amenity', name: 'Water station (40 taps)', kindLabel: 'Water' } });
    expect(screen.queryByText('Water')).toBeNull();
  });

  it('gives stages with no spot yet their names and Close only', () => {
    renderCard({
      place: { ...stage, id: 'stages:s1', name: 'Basscon, Mutate, Unreal', kindLabel: 'Exact locations not announced yet', isGroup: true },
    });
    expect(screen.getByRole('dialog')).toHaveTextContent(/^Basscon, Mutate, UnrealExact locations not announced yet$/);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Close']);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('never cuts the names of many stages with no spot', () => {
    const name = Array.from({ length: 9 }, (_, i) => `Long Stage Name ${i + 1}`).join(', ');
    renderCard({ place: { ...stage, name, isGroup: true } });
    expect(screen.getByText(name).className).not.toContain('line-clamp');
  });

  it('has a neutral border, since aqua means selected', () => {
    renderCard();
    const card = screen.getByRole('dialog', { name: 'Mainstage' });
    expect(card).toHaveClass('border-border');
    expect(card).not.toHaveAttribute('style');
  });

  it('sits above the map attribution button instead of covering it', () => {
    renderCard();
    expect(screen.getByRole('dialog', { name: 'Mainstage' }).className).toContain('bottom-9');
  });

  it('asks for location when there is no fix', () => {
    const props = renderCard({ selfCoord: null, geoState: 'idle' });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on location to see how far it is' }));
    expect(props.onLocate).toHaveBeenCalledTimes(1);
  });

  it('hides Set as meeting point for a meeting point and when the callback is missing', () => {
    renderCard({ place: { ...stage, kind: 'meeting-point', kindLabel: 'Meeting point' } });
    expect(screen.queryByRole('button', { name: 'Set as meeting point' })).toBeNull();
  });

  it('hides Set as meeting point without a callback', () => {
    renderCard({ onSetMeetingPoint: undefined });
    expect(screen.queryByRole('button', { name: 'Set as meeting point' })).toBeNull();
  });

  it('passes the place to Set as meeting point', () => {
    const props = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Set as meeting point' }));
    expect(props.onSetMeetingPoint).toHaveBeenCalledWith(stage);
  });

  it('falls back to the clipboard and shows Copied for 2 seconds', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderCard();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    });
    expect(writeText).toHaveBeenCalledWith(placeShareText(stage));
    expect(screen.getByText('Copied')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('says so when the link cannot be copied, then clears the message', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderCard();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('Could not copy the link.');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('uses navigator.share when present', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    renderCard();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    });
    expect(share).toHaveBeenCalledWith({ text: placeShareText(stage) });
  });

  it('copies the text instead when the share sheet cannot open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const share = vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderCard();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    });
    expect(writeText).toHaveBeenCalledWith(placeShareText(stage));
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
  });

  it('calls onClose on Escape', () => {
    const props = renderCard();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape pressed inside another dialog', () => {
    const props = renderCard();
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    const field = document.createElement('input');
    other.appendChild(field);
    document.body.appendChild(other);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
    other.remove();
  });

  it('gives Escape to a dialog that has just opened, while the focus is still on the card', async () => {
    const props = renderCard();
    const top = document.createElement('div');
    top.setAttribute('role', 'dialog');
    top.dataset.state = 'open';
    const got = vi.fn();
    top.addEventListener('keydown', got);
    document.body.append(top);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(got).toHaveBeenCalledTimes(1));
    expect(props.onClose).not.toHaveBeenCalled();
    top.remove();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('gives a long place name two lines and a full-text title', () => {
    renderCard({ place: { ...stage, name: 'The Very Long Mainstage Name Of The Festival' } });
    const name = screen.getByText('The Very Long Mainstage Name Of The Festival');
    expect(name).toHaveAttribute('title', 'The Very Long Mainstage Name Of The Festival');
    expect(name).toHaveClass('line-clamp-2');
  });
});
