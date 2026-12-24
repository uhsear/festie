import type React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ScheduleViewSwitcher from './ScheduleViewSwitcher';

const mockLocation = { pathname: '/grid' };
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

const setScheduleView = vi.fn();
const storeState: Record<string, unknown> = {};
vi.mock('@festie/shared', () => ({
  useFestivalStore: (selector: (s: unknown) => unknown) => selector({ scheduleView: null, setScheduleView, ...storeState }),
}));

describe('ScheduleViewSwitcher', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const name of Object.keys(storeState)) delete storeState[name];
    storeState.sets = [{ id: 't', startTime: '20:00', endTime: '21:00' }];
  });

  it('drops the Grid link while no set has a time, and when the festival has no set at all', () => {
    mockLocation.pathname = '/cards';
    storeState.currentFestival = { id: 'f', name: 'Hush', status: 'published', lineup: [] };
    storeState.days = [{ id: 'd', date: '2026-12-27', dayIndex: 0 }];
    storeState.sets = [{ id: 's', festivalId: 'f', stageId: 'st', artist: 'Ada', dayIndex: 0 }];
    render(<ScheduleViewSwitcher />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Cards']);
    expect(screen.getByRole('button', { name: /Grid/ })).toBeDisabled();
  });

  it('gives the view links a pressed state but not the disabled Grid switch', () => {
    mockLocation.pathname = '/cards';
    storeState.currentFestival = { id: 'f', name: 'Hush', status: 'published', lineup: [] };
    storeState.days = [{ id: 'd', date: '2026-12-27', dayIndex: 0 }];
    storeState.sets = [{ id: 's', festivalId: 'f', stageId: 'st', artist: 'Ada', dayIndex: 0 }];
    render(<ScheduleViewSwitcher />);
    expect(screen.getByRole('link', { name: 'Cards' })).toHaveClass('press-scale');
    expect(screen.getByRole('button', { name: /Grid/ })).not.toHaveClass('press-scale');
  });

  it('keeps the Grid link while /grid is the active route, even with no timed set', () => {
    mockLocation.pathname = '/grid';
    storeState.sets = [];
    render(<ScheduleViewSwitcher />);
    expect(screen.getByRole('link', { name: 'Grid' })).toHaveAttribute('aria-current', 'page');
  });

  it('drops the Grid link for a festival with only a lineup', () => {
    mockLocation.pathname = '/cards';
    storeState.sets = [];
    render(<ScheduleViewSwitcher />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Cards']);
  });

  it('renders two links and marks only the current view', () => {
    mockLocation.pathname = '/grid';
    render(<ScheduleViewSwitcher />);
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Cards' })).toHaveAttribute('href', '/cards');
    expect(screen.getByRole('link', { name: 'Grid' })).toHaveAttribute('href', '/grid');
    expect(screen.getByRole('link', { name: 'Grid' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Cards' })).not.toHaveAttribute('aria-current');
  });

  it('keeps a 44px-wide target and a tooltip label when the text label is hidden on phones', () => {
    render(<ScheduleViewSwitcher />);
    const link = screen.getByRole('link', { name: 'Grid' });
    expect(link).toHaveAttribute('title', 'Grid');
    expect(link.className).toContain('max-sm:min-w-11');
  });

  it('shows icons only on phones and in short windows, and keeps the name for screen readers', () => {
    render(<ScheduleViewSwitcher />);
    expect(screen.getByText('Grid')).toHaveClass('max-sm:sr-only', 'short:sr-only');
    expect(screen.getByRole('link', { name: 'Grid' })).toBeInTheDocument();
  });

  it('lists Cards, Grid in order', () => {
    render(<ScheduleViewSwitcher />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Cards', 'Grid']);
  });

  it('lights the pressed view at once, then opens it', async () => {
    mockLocation.pathname = '/cards';
    render(<ScheduleViewSwitcher />);
    const grid = screen.getByRole('link', { name: 'Grid' });
    fireEvent.click(grid);
    expect(grid).toHaveClass('bg-accent-aqua', 'transition-[scale]', 'motion-reduce:!transition-none');
    expect(grid).toHaveAttribute('data-glide-on');
    expect(screen.getByRole('link', { name: 'Cards' })).not.toHaveAttribute('data-glide-on');
    expect(grid).not.toHaveAttribute('aria-current');
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/grid' }));
  });

  it('treats / as the cards view', () => {
    mockLocation.pathname = '/';
    render(<ScheduleViewSwitcher />);
    expect(screen.getByRole('link', { name: 'Cards' })).toHaveAttribute('aria-current', 'page');
  });

  it('records the view on a view route', () => {
    mockLocation.pathname = '/grid';
    render(<ScheduleViewSwitcher />);
    expect(setScheduleView).toHaveBeenCalledWith('grid');
  });

  it('does not record the / alias', () => {
    mockLocation.pathname = '/';
    render(<ScheduleViewSwitcher />);
    expect(setScheduleView).not.toHaveBeenCalled();
  });
});
