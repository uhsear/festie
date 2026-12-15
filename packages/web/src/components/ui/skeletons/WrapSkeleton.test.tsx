import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import WrapSkeleton from './WrapSkeleton';

describe('WrapSkeleton', () => {
  it('announces loading as a status with sr-only text', () => {
    render(<WrapSkeleton />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Loading wrap…')).toBeInTheDocument();
  });

  it('renders with aria-busy for loading state', () => {
    render(<WrapSkeleton />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });

  it('draws the poster before the tab pills, as the loaded page does', () => {
    render(<WrapSkeleton />);
    expect(screen.getAllByTestId('wrap-poster')).toHaveLength(1);
    const poster = screen.getByTestId('wrap-poster');
    expect(poster.nextElementSibling?.className).toContain('flex');
  });

  it('uses skeleton class for placeholder blocks', () => {
    const { container } = render(<WrapSkeleton />);
    const skeletons = container.querySelectorAll('.skeleton-shimmer');
    expect(skeletons.length).toBeGreaterThan(0);
  });
});
