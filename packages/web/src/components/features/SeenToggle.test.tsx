import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SeenToggle from './SeenToggle';

describe('SeenToggle', () => {
  it('draws the focus ring in dark ink on the aqua selected segment and aqua on the idle one', () => {
    render(<SeenToggle name="Zebra" value onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Saw it, Zebra', pressed: true }).className).toContain(
      'focus-visible:outline-[var(--text-on-light-accent)]',
    );
    const idle = screen.getByRole('button', { name: 'Missed it, Zebra', pressed: false });
    expect(idle.className).toContain('focus-visible:outline-accent-aqua');
    expect(idle.className).not.toContain('focus-visible:outline-[var(--text-on-light-accent)]');
  });
});
