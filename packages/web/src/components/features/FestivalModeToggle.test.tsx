import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useFestivalModeStore } from '@festie/shared';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import FestivalModeToggle from './FestivalModeToggle';

let mockPathname = '/cards';
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: mockPathname }),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        e.preventDefault();
        (rest.onClick as (() => void) | undefined)?.();
      }}
    >
      {children}
    </a>
  ),
}));

describe('FestivalModeToggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFestivalModeStore.setState({ lowPowerMode: false });
  });

  it('renders a link to /festival-mode with no aria-current elsewhere', () => {
    mockPathname = '/cards';
    render(<FestivalModeToggle />);
    const link = screen.getByTestId('festival-mode-toggle');
    expect(link).toHaveAttribute('href', '/festival-mode');
    expect(link).not.toHaveAttribute('aria-current');
  });

  it('keeps its name when the text hides below 390px', () => {
    mockPathname = '/cards';
    render(<FestivalModeToggle />);
    const link = screen.getByTestId('festival-mode-toggle');
    expect(link).toHaveAccessibleName('Now & Next');
    expect(screen.getByText('Now & Next')).toHaveClass('max-[389px]:hidden');
  });

  it('keeps the words down to 360px for a member, who has no "Sign in" beside it', () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'alice' } as never });
    onTestFinished(() => {
      useAuthStore.setState({ user: null });
    });
    const { rerender } = render(<FestivalModeToggle />);
    expect(screen.getByText('Now & Next')).toHaveClass('max-[359px]:hidden');
    expect(screen.getByText('Now & Next')).not.toHaveClass('max-[389px]:hidden', 'max-md:hidden');
    rerender(<FestivalModeToggle compact />);
    expect(screen.getByText('Now & Next')).toHaveClass('max-md:hidden');
    expect(screen.getByTestId('festival-mode-toggle')).toHaveAccessibleName('Now & Next');
  });

  it('glows on /festival-mode only while the festival is on', () => {
    mockPathname = '/festival-mode';
    // Local calendar date: festivalStatus reads a zoneless festival in device time, so a UTC date is tomorrow late in the evening west of UTC.
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA');
    const set = (offset: number) =>
      useFestivalStore.setState({ currentFestival: { id: 'f1', name: 'F' } as never, days: [{ id: 'd1', label: 'D', date: day(offset) }] as never });
    set(30);
    const { unmount } = render(<FestivalModeToggle />);
    expect(screen.getByTestId('festival-mode-toggle')).toHaveClass('bg-bg-chosen', 'text-text-chosen');
    expect(screen.getByTestId('festival-mode-toggle')).not.toHaveClass('shadow-lg');
    unmount();
    set(0);
    render(<FestivalModeToggle />);
    expect(screen.getByTestId('festival-mode-toggle')).toHaveClass('shadow-lg');
    useFestivalStore.setState({ currentFestival: null, days: [] });
  });

  it('marks aria-current=page on /festival-mode', () => {
    mockPathname = '/festival-mode';
    render(<FestivalModeToggle />);
    expect(screen.getByTestId('festival-mode-toggle')).toHaveAttribute('aria-current', 'page');
  });

  it('does not change store state on click', async () => {
    mockPathname = '/cards';
    const before = useFestivalModeStore.getState();
    render(<FestivalModeToggle />);
    await userEvent.click(screen.getByTestId('festival-mode-toggle'));
    expect(useFestivalModeStore.getState()).toBe(before);
  });
});
