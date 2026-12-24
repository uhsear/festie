import type React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BottomNav from './BottomNav';

const mockLocation = { pathname: '/cards', href: '/cards' };
const mockNavigate = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => mockLocation,
  useNavigate: () => mockNavigate,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

let mockUser: { id: string; username: string } | null = null;
const mockFestival = { scheduleView: null as string | null, sets: [], days: [], currentFestival: null };
vi.mock('@festie/shared', () => ({
  useAuthStore: (selector: (s: { user: typeof mockUser }) => unknown) => selector({ user: mockUser }),
  useFestivalStore: (selector: (s: typeof mockFestival) => unknown) => selector(mockFestival),
}));

vi.mock('@festie/shared/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@festie/shared/utils')>()),
  isFestivalOver: () => true,
}));

const mockBadge = vi.hoisted(() => ({ value: { count: 0, dot: false, label: null as string | null } }));
vi.mock('../../hooks/useCrewAttention', () => ({ useCrewAttention: () => mockBadge.value }));

describe('BottomNav', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBadge.value = { count: 0, dot: false, label: null };
    mockUser = null;
    mockFestival.scheduleView = null;
    mockLocation.pathname = '/cards';
  });

  it('renders the five sections in shared order for a signed-in user', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([
      'Lineup',
      'Picks',
      'Crew',
      'Map',
      'More',
    ]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/cards', '/picks', '/crew', '/map', '/account']);
  });

  it('gives every tab a pressed state', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    for (const link of within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link')) {
      expect(link).toHaveClass('press-scale');
    }
  });

  it('lights the pressed tab at once and leaves aria-current on the route, which the Map padding rule reads', async () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    const map = screen.getByLabelText('Map');
    fireEvent.click(map);
    expect(map).toHaveClass('text-accent-aqua', 'transition-[scale]', 'motion-reduce:!transition-none');
    expect(map).not.toHaveAttribute('aria-current');
    expect(screen.getByLabelText('Lineup')).not.toHaveClass('text-accent-aqua');
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('aria-current', 'page');
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/map', search: undefined }));
  });

  it('opens only the last of two quick presses', async () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    fireEvent.click(screen.getByLabelText('Picks'));
    fireEvent.click(screen.getByLabelText('Crew'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(mockNavigate).toHaveBeenCalledExactlyOnceWith({ to: '/crew', search: undefined });
  });

  it('sends a guest from the More slot to sign in, with the way back', async () => {
    render(<BottomNav />);
    fireEvent.click(screen.getByLabelText('Sign in'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/cards' } }));
  });

  it.each([
    ['its height while it is a bar', 844, 59, '59px'],
    ['0 while it is a rail, which takes no room below', 64, 390, '0px'],
    ['0 while it is hidden from lg', 0, 0, '0px'],
  ])('publishes --bottom-nav-h as %s', (_name, inlineSize, blockSize, expected) => {
    let resize: ResizeObserverCallback = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    });
    try {
      render(<BottomNav />);
      act(() => resize([{ borderBoxSize: [{ inlineSize, blockSize }] } as unknown as ResizeObserverEntry], {} as ResizeObserver));
      expect(document.documentElement.style.getPropertyValue('--bottom-nav-h')).toBe(expected);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is a plain container, not a second contentinfo landmark', () => {
    render(<BottomNav />);
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });

  it('shows a count on the Crew tab and labels it', () => {
    mockUser = { id: 'u1', username: 'alice' };
    mockBadge.value = { count: 2, dot: false, label: '2' };
    render(<BottomNav />);
    expect(screen.getByLabelText('Crew, 2 new')).toHaveTextContent('2');
  });

  it('draws the Crew count solid, so the icon does not show through', () => {
    mockUser = { id: 'u1', username: 'alice' };
    mockBadge.value = { count: 2, dot: false, label: '2' };
    render(<BottomNav />);
    const badge = screen.getByText('2');
    expect(badge).toHaveClass('bg-accent-aqua', 'ring-2');
    expect(badge).not.toHaveClass('bg-accent-aqua/20');
  });

  it('keeps the visible text (label, then count) inside the Crew tab name', () => {
    mockUser = { id: 'u1', username: 'alice' };
    mockBadge.value = { count: 12, dot: false, label: '9+' };
    render(<BottomNav />);
    const link = screen.getByRole('link', { name: 'Crew, 9+ new' });
    expect(link.textContent).toBe('Crew 9+');
  });

  it('shows a dot on the Crew tab when only the balance changed', () => {
    mockUser = { id: 'u1', username: 'alice' };
    mockBadge.value = { count: 0, dot: true, label: '' };
    render(<BottomNav />);
    expect(screen.getByLabelText('Crew, needs attention')).toBeInTheDocument();
  });

  it('points Lineup at the remembered view', () => {
    mockFestival.scheduleView = 'grid';
    // Grid needs a timed set: with none, Lineup goes to Cards.
    mockFestival.sets = [{ id: 's', startTime: '20:00', endTime: '21:00' }] as never;
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('href', '/grid');
  });

  it('shows all five slots for guests, with Sign in in the More slot', () => {
    render(<BottomNav />);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
    expect(screen.getByLabelText('Sign in')).toHaveTextContent('Sign in');
    expect(screen.getByLabelText('Sign in')).toHaveAttribute('href', '/login');
    expect(screen.queryByLabelText('More')).not.toBeInTheDocument();
  });

  it('never renders a Wrap tab, even when the festival is over', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    expect(screen.queryByLabelText('Wrap')).not.toBeInTheDocument();
  });

  it('marks the active item with aria-current=page', () => {
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('aria-current', 'page');
  });

  it('does not mark inactive items as current', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    expect(screen.getByLabelText('Crew')).not.toHaveAttribute('aria-current');
  });

  it('treats "/" as equivalent to "/cards" for active state', () => {
    mockLocation.pathname = '/';
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('aria-current', 'page');
  });

  it('keeps Lineup active across the timeline and grid views', () => {
    mockLocation.pathname = '/timeline';
    const { unmount } = render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('aria-current', 'page');
    unmount();
    mockLocation.pathname = '/grid';
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveAttribute('aria-current', 'page');
  });

  it('keeps Crew active on /compare and /crew-plan', () => {
    mockUser = { id: 'u1', username: 'alice' };
    mockLocation.pathname = '/compare';
    const { unmount } = render(<BottomNav />);
    expect(screen.getByLabelText('Crew')).toHaveAttribute('aria-current', 'page');
    unmount();
    mockLocation.pathname = '/crew-plan';
    render(<BottomNav />);
    expect(screen.getByLabelText('Crew')).toHaveAttribute('aria-current', 'page');
  });

  it('renders tabs as real links with hrefs', () => {
    render(<BottomNav />);
    expect(screen.getByRole('link', { name: 'Lineup' })).toHaveAttribute('href', '/cards');
  });

  it('renders a navigation landmark', () => {
    render(<BottomNav />);
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('keeps every nav item keyboard-reachable (no roving tabindex)', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).not.toHaveAttribute('tabindex', '-1');
    expect(screen.getByLabelText('Crew')).not.toHaveAttribute('tabindex', '-1');
  });

  it('gives Picks its own icon, not the star', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    const picks = screen.getByLabelText('Picks').querySelector('svg')!;
    expect(picks).toHaveAttribute('data-icon', 'picks');
    expect(picks.getAttribute('class')).not.toContain('lucide-star');
  });

  it('draws the lit tab solid and the others as outlines, from the press on', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    const fills = () =>
      within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link').map((l) => l.querySelector('svg')!.getAttribute('fill'));
    expect(fills()).toEqual(['currentColor', 'none', 'none', 'none', 'none']);
    fireEvent.click(screen.getByLabelText('Map'));
    expect(fills()).toEqual(['none', 'none', 'none', 'currentColor', 'none']);
  });

  it('scrolls the page to its top when its own tab is pressed again', () => {
    window.history.replaceState(null, '', '/cards');
    document.body.insertAdjacentHTML('beforeend', '<div data-page><main id="main-content"></main></div>');
    const scroller = document.querySelector('[data-page]')!;
    scroller.scrollTop = 700;
    scroller.scrollTo = vi.fn() as never;
    render(<BottomNav />);
    fireEvent.click(screen.getByLabelText('Picks'));
    expect(scroller.scrollTo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Lineup'));
    expect(scroller.scrollTo).toHaveBeenCalledOnce();
    scroller.remove();
    window.history.replaceState(null, '', '/');
  });

  it('shows the tab names in normal case, like the phone', () => {
    render(<BottomNav />);
    expect(screen.getByLabelText('Lineup')).toHaveClass('normal-case', 'tracking-normal');
  });

  it('renders label text for each section', () => {
    mockUser = { id: 'u1', username: 'alice' };
    render(<BottomNav />);
    for (const label of ['Lineup', 'Picks', 'Crew', 'Map', 'More']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});
