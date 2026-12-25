import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Badge from './Badge';

describe('Badge', () => {
  it('renders children text', () => {
    render(<Badge>3 picks</Badge>);
    expect(screen.getByText('3 picks')).toBeInTheDocument();
  });

  it('renders as a span element', () => {
    render(<Badge>test</Badge>);
    expect(screen.getByText('test').tagName).toBe('SPAN');
  });

  it('defaults to count variant', () => {
    render(<Badge>5</Badge>);
    const el = screen.getByText('5');
    expect(el.className).not.toContain('bg-');
    expect(el.className).toContain('tabular-nums');
    expect(el.className).toContain('text-text-secondary');
  });

  it('applies must variant styling', () => {
    render(<Badge variant="must">Must</Badge>);
    const el = screen.getByText('Must');
    expect(el.className).not.toContain('bg-');
    expect(el.querySelector('[data-mark="must"]')!.parentElement!.style.color).toBe('var(--color-priority-must)');
  });

  it('applies want variant styling', () => {
    render(<Badge variant="want">Want</Badge>);
    const el = screen.getByText('Want');
    expect(el.className).not.toContain('bg-');
    expect(el.querySelector('[data-mark="want"]')!.parentElement!.style.color).toBe('var(--color-priority-want)');
  });

  it('applies maybe variant styling', () => {
    render(<Badge variant="maybe">Maybe</Badge>);
    const el = screen.getByText('Maybe');
    expect(el.className).not.toContain('bg-');
    expect(el.querySelector('[data-mark="maybe"]')!.parentElement!.style.color).toBe('var(--color-priority-maybe)');
  });

  it('applies outline variant styling', () => {
    render(<Badge variant="outline">Info</Badge>);
    const el = screen.getByText('Info').parentElement!;
    expect(el.className).not.toMatch(/\bbg-|\bborder/);
    expect(el.className).toContain('text-text-secondary');
  });

  it('applies custom className', () => {
    render(<Badge className="ml-2">badge</Badge>);
    const el = screen.getByText('badge');
    expect(el.className).toContain('ml-2');
  });

  it('always has base layout classes', () => {
    render(<Badge>base</Badge>);
    const el = screen.getByText('base');
    expect(el.className).toContain('inline-flex');
    expect(el.className).toContain('items-center');
    expect(el.className).not.toContain('rounded');
    expect(el.className).toContain('--font-size-14');
    expect(el.className).toContain('font-medium');
  });

  it('renders React node children', () => {
    render(
      <Badge>
        <span data-testid="inner">icon</span> text
      </Badge>,
    );
    expect(screen.getByTestId('inner')).toBeInTheDocument();
  });
});
