import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CountBadge from './CountBadge';

describe('CountBadge', () => {
  it('is a 20px capsule at the 12px caption size, so every count looks the same', () => {
    render(<CountBadge>3</CountBadge>);
    expect(screen.getByText('3')).toHaveClass('min-w-5', 'h-5', 'rounded-full', 'bg-accent-aqua/20', 'text-[length:var(--font-size-12)]');
  });

  it('renders a solid aqua disc for counts over an icon', () => {
    render(<CountBadge tone="solid">4</CountBadge>);
    expect(screen.getByText('4')).toHaveClass('bg-accent-aqua', 'font-bold', 'h-5');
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
