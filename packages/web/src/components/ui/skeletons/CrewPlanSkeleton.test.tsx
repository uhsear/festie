import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CrewPlanSkeleton from './CrewPlanSkeleton';

describe('CrewPlanSkeleton', () => {
  it('announces loading once, as a busy status group', () => {
    render(<CrewPlanSkeleton />);
    const status = screen.getByRole('status', { name: 'Loading' });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('has the page heading the loaded view has', () => {
    render(<CrewPlanSkeleton />);
    expect(screen.getByRole('heading', { level: 1, name: 'Crew plan' })).toBeInTheDocument();
  });

  it('uses the panes of the loaded view', () => {
    const { container } = render(<CrewPlanSkeleton />);
    expect(container.querySelector('.page-panes')!.children).toHaveLength(2);
  });

  it('renders 4 list rows', () => {
    render(<CrewPlanSkeleton />);
    expect(screen.getAllByTestId('crew-plan-row')).toHaveLength(4);
  });
});
