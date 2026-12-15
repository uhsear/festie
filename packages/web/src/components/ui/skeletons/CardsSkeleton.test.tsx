import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CardsSkeleton from './CardsSkeleton';

describe('CardsSkeleton', () => {
  it('announces loading as a status with sr-only text', () => {
    render(<CardsSkeleton />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Loading sets…')).toBeInTheDocument();
  });

  it('renders with aria-busy for loading state', () => {
    render(<CardsSkeleton />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-label');
  });

  it('renders 8 placeholder cards', () => {
    const { container } = render(<CardsSkeleton />);
    const cards = container.querySelectorAll('.card-enter');
    expect(cards.length).toBe(8);
  });

  it('applies staggered animation delays', () => {
    const { container } = render(<CardsSkeleton />);
    const cards = container.querySelectorAll('.card-enter');
    const firstDelay = cards[0]?.getAttribute('style');
    const lastDelay = cards[7]?.getAttribute('style');
    expect(firstDelay).toContain('animation-delay: 0ms');
    expect(lastDelay).toContain('animation-delay: 210ms');
  });

  it('renders skeleton placeholders inside each card', () => {
    const { container } = render(<CardsSkeleton />);
    const skeletons = container.querySelectorAll('.skeleton-shimmer');
    // Each card has: stage pill + artist name + time + 3 priority buttons = 6
    expect(skeletons.length).toBe(8 * 6);
  });
});
