import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SeenToggle from './SeenToggle';

describe('SeenToggle', () => {
  it('marks only the chosen half with the chosen look, and draws the same focus ring outside both halves', () => {
    render(<SeenToggle name="Zebra" value onChange={vi.fn()} />);
    const chosen = screen.getByRole('button', { name: 'Saw it, Zebra', pressed: true });
    const idle = screen.getByRole('button', { name: 'Missed it, Zebra', pressed: false });
    expect(chosen).toHaveClass('bg-bg-chosen', 'text-text-chosen');
    expect(idle).not.toHaveClass('bg-bg-chosen');
    // Aqua on the tint would be faint, so the ring stands off the half, on the ground of the page.
    for (const half of [chosen, idle]) expect(half).toHaveClass('focus-visible:outline-accent-aqua', 'focus-visible:outline-offset-2');
  });
});
