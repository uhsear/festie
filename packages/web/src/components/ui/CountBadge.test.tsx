import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CountBadge from './CountBadge';

describe('CountBadge', () => {
  it('is a 20px capsule at the 12px caption size, so every count looks the same', () => {
    render(<CountBadge>3</CountBadge>);
    expect(screen.getByText('3')).toHaveClass('min-w-5', 'h-5', 'rounded-full', 'bg-accent-aqua', 'text-[length:var(--font-size-12)]');
  });

  it('is a solid aqua disc with the ink for light fills', () => {
    render(<CountBadge>4</CountBadge>);
    expect(screen.getByText('4')).toHaveClass('bg-accent-aqua', 'font-semibold', 'h-5', 'text-[var(--text-on-light-accent)]');
  });

  it('is only a number in second ink when it is plain', () => {
    render(<CountBadge kind="plain">36</CountBadge>);
    expect(screen.getByText('36')).toHaveClass('text-text-secondary', 'tabular-nums');
    expect(screen.getByText('36')).not.toHaveClass('bg-accent-aqua');
    expect(screen.getByText('36')).not.toHaveClass('h-5');
  });

  it('lets the caller position it and pass a11y attributes', () => {
    render(
      <CountBadge className="absolute top-1 right-1" aria-hidden="true">
        9+
      </CountBadge>,
    );
    const badge = screen.getByText('9+');
    expect(badge).toHaveClass('absolute', 'right-1');
    expect(badge).toHaveAttribute('aria-hidden', 'true');
  });
});
