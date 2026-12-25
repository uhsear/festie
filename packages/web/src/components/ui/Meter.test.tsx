import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Meter from './Meter';

const fill = (container: HTMLElement) => container.querySelector<HTMLElement>('[aria-hidden="true"] > div')!;

describe('Meter', () => {
  it('shows the word and the number, and keeps the bar away from the screen reader', () => {
    const { container } = render(<Meter value={42} label="Gate B" number="42%" />);
    expect(screen.getByText('Gate B')).toBeInTheDocument();
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(fill(container).style.transform).toBe('scaleX(0.42)');
  });

  it.each([
    [0, 'scaleX(0)'],
    [-5, 'scaleX(0)'],
    [140, 'scaleX(1)'],
  ])('draws %s as %s', (value, transform) => {
    const { container } = render(<Meter value={value} />);
    expect(fill(container).style.transform).toBe(transform);
  });
});
