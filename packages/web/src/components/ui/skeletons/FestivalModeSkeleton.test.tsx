import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FestivalModeSkeleton from './FestivalModeSkeleton';

describe('FestivalModeSkeleton', () => {
  it('announces loading once as a status', () => {
    render(<FestivalModeSkeleton />);
    const status = screen.getByRole('status', { name: 'Loading Now & Next' });
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Loading Now & Next…')).toBeNull();
  });

  it('uses the loaded page width and two-column grid, with no stale header row', () => {
    const { container } = render(<FestivalModeSkeleton />);
    expect(container.firstElementChild).toHaveClass('max-w-[560px]', 'lg:max-w-5xl');
    expect(container.querySelector('.lg\\:grid-cols-2')).toBeInTheDocument();
    expect(container.querySelector('.justify-between')).toBeNull();
  });

  it('reserves 1 NOW card, 2 UP NEXT cards and 1 crew card', () => {
    const { container } = render(<FestivalModeSkeleton />);
    const sections = container.querySelectorAll('section');
    expect(sections.length).toBe(3);
    expect(sections[0]?.querySelectorAll('.fm-card-enter').length).toBe(1);
    expect(sections[1]?.querySelectorAll('.fm-card-enter').length).toBe(2);
    expect(sections[2]?.querySelectorAll('.fm-card-enter').length).toBe(1);
  });

  it('labels the sections', () => {
    render(<FestivalModeSkeleton />);
    expect(screen.getByText('NOW')).toBeInTheDocument();
    expect(screen.getByText('UP NEXT')).toBeInTheDocument();
  });

  it('uses skeleton class for placeholder blocks', () => {
    const { container } = render(<FestivalModeSkeleton />);
    expect(container.querySelectorAll('.skeleton-shimmer').length).toBeGreaterThan(0);
  });
});
