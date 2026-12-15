import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import TimelineLegend from './TimelineLegend';

describe('TimelineLegend', () => {
  it('words the clash row as the shared grid hint', () => {
    const { container } = render(<TimelineLegend />);
    expect(container.textContent).toContain('Clashes with another of your picks');
    expect(container.querySelectorAll('[data-clash-hatch]')).toHaveLength(1);
    expect(container.querySelector('svg.lucide-triangle-alert')).toBeNull();
  });

  it('draws the crew row as the count pill and adds the clash minutes row', () => {
    const { container } = render(<TimelineLegend />);
    expect(container.querySelector('svg.lucide-users')).not.toBeNull();
    expect(container.textContent).toContain('Minutes your picks overlap');
    expect(container.querySelector('ul')).toHaveAttribute('role', 'list');
  });
});

describe('TimelineLegend disclosure', () => {
  it('shows a hidden chevron and puts no aria-label on details', () => {
    const { container } = render(<TimelineLegend />);
    expect(container.querySelector('details')!.hasAttribute('aria-label')).toBe(false);
    expect(container.querySelector('summary svg[aria-hidden="true"]')).not.toBeNull();
  });
});
