import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PicksSkeleton from './PicksSkeleton';

describe('PicksSkeleton', () => {
  it('announces loading once, through the status label', () => {
    render(<PicksSkeleton />);
    expect(screen.getByRole('status', { name: 'Loading picks' })).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText('Loading picks…')).not.toBeInTheDocument();
  });

  it('renders with aria-busy for loading state', () => {
    render(<PicksSkeleton />);
    expect(screen.getByLabelText('Loading picks')).toHaveAttribute('aria-busy', 'true');
  });

  it('renders a tab toolbar and two day groups', () => {
    const { container } = render(<PicksSkeleton />);
    expect(screen.getByTestId('picks-skeleton-toolbar')).toBeInTheDocument();
    expect(container.querySelectorAll('.mb-4').length).toBe(2);
  });

  it('renders the plan-row card classes with no conflicting grid and flex', () => {
    const { container } = render(<PicksSkeleton />);
    const items = container.querySelectorAll('.pick-item');
    expect(items.length).toBe(5);
    items.forEach((el) => {
      expect(el).toHaveClass('rounded-lg');
      expect(el).not.toHaveClass('grid');
    });
  });

  it('uses skeleton class for placeholder blocks', () => {
    const { container } = render(<PicksSkeleton />);
    const skeletons = container.querySelectorAll('.skeleton-shimmer');
    expect(skeletons.length).toBeGreaterThan(0);
  });
});
