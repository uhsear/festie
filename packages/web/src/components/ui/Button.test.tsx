import type React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Button, { buttonClasses } from './Button';

describe('Button', () => {
  it('adds a screen-reader loading cue while busy and keeps the label', () => {
    const { rerender } = render(<Button isLoading>Save</Button>);
    expect(screen.getByRole('button', { name: /Save.*loading/ })).toHaveAttribute('aria-busy', 'true');
    rerender(<Button isLoading loadingLabel="Saving…">Save</Button>);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    rerender(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('takes aria-disabled from a caller whose button waits, and stays focusable', () => {
    render(<Button aria-disabled>Send link</Button>);
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
  });

  it('renders children', () => {
    render(<Button>Click me</Button>);
    expect(screen.getByRole('button', { name: 'Click me' })).toBeInTheDocument();
  });

  it('fires onClick when clicked', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Press</Button>);
    await user.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  describe('leading icon padding', () => {
    it.each([
      ['sm', 'px-3', 'pl-2.5'],
      ['md', 'px-4', 'pl-3.5'],
      ['lg', 'px-5', 'pl-4.5'],
    ] as const)('takes 2px less padding on the icon side at size %s', (size, px, pl) => {
      render(<Button size={size} icon={<svg data-testid="i" />}>Go</Button>);
      const cls = screen.getByRole('button').className;
      expect(cls).toContain(px);
      expect(cls).toContain(pl);
    });

    it('keeps symmetric padding without an icon', () => {
      render(<Button>Go</Button>);
      expect(screen.getByRole('button').className).not.toMatch(/(^|\s)pl-/);
    });
  });

  describe('variants', () => {
    it('applies primary variant by default', () => {
      render(<Button>Primary</Button>);
      expect(screen.getByRole('button').className).toContain('bg-accent-aqua');
    });

    it('applies danger variant', () => {
      render(<Button variant="danger">Delete</Button>);
      // Deepened coral so white label text passes WCAG AA (coral=danger only).
      expect(screen.getByRole('button').className).toContain('bg-accent-coral-strong');
    });

    it.each(['quiet', 'ghost', 'utility'] as const)('draws %s as the quiet grey pill', (variant) => {
      render(<Button variant={variant}>Quiet</Button>);
      expect(screen.getByRole('button')).toHaveClass('bg-[var(--color-overlay-5)]', 'text-text-primary');
      expect(screen.getByRole('button').className).not.toContain('text-text-secondary');
      expect(screen.getByRole('button').className).not.toContain('border-border-light');
    });

    it('draws a quiet button with the danger tone in danger ink on the quiet ground', () => {
      render(<Button variant="quiet" tone="danger">Leave crew</Button>);
      expect(screen.getByRole('button')).toHaveClass('bg-[var(--color-overlay-5)]', 'text-text-danger');
      expect(screen.getByRole('button').className).not.toMatch(/(^|\s)text-text-primary(\s|$)/);
    });

    it('gives a floating button a solid ground and a line', () => {
      render(<Button variant="quiet" floating>Back to top</Button>);
      expect(screen.getByRole('button')).toHaveClass('bg-bg-card', 'border-border-edge');
      expect(screen.getByRole('button').className).not.toContain('overlay-5');
    });

    it('applies secondary variant', () => {
      render(<Button variant="secondary">Secondary</Button>);
      expect(screen.getByRole('button').className).toContain('border-accent-aqua/70');
      expect(screen.getByRole('button').className).toContain('text-text-primary');
      expect(screen.getByRole('button').className).not.toContain('text-text-secondary');
    });
  });

  describe('shared vocabulary', () => {
    it('is a pill', () => {
      render(<Button>x</Button>);
      expect(screen.getByRole('button').className).toContain('rounded-full');
    });
  });

  describe('sizes', () => {
    it('applies md size by default', () => {
      render(<Button>Medium</Button>);
      expect(screen.getByRole('button')).toHaveClass('min-h-11', 'px-4', 'text-sm', '[&_svg]:size-4');
    });

    it('draws the old sm size as md', () => {
      render(<Button size="sm">Small</Button>);
      expect(screen.getByRole('button').className).toBe(buttonClasses());
    });

    it('applies lg size', () => {
      render(<Button size="lg">Large</Button>);
      expect(screen.getByRole('button')).toHaveClass(
        'min-h-[3.25rem]',
        'px-4.5',
        'text-[length:min(1rem,20.8px)]',
        '[&_svg]:size-5',
      );
      expect(screen.getByRole('button').className).not.toMatch(/(^|\s)(text-sm|min-h-11|px-4)(\s|$)/);
    });
  });

  describe('chosen state', () => {
    it('says and shows that it is on, with a check in place of the icon', () => {
      const { container, rerender } = render(
        <Button variant="quiet" on={false} icon={<svg data-testid="i" />}>
          Going
        </Button>,
      );
      expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button')).toHaveClass('bg-[var(--color-overlay-5)]');
      expect(screen.getByTestId('i')).toBeInTheDocument();
      rerender(
        <Button variant="quiet" on icon={<svg data-testid="i" />}>
          Going
        </Button>,
      );
      expect(screen.getByRole('button', { name: 'Going' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button')).toHaveClass('bg-bg-chosen', 'text-text-chosen');
      expect(container.querySelector('.lucide-check')).toBeInTheDocument();
      expect(screen.queryByTestId('i')).not.toBeInTheDocument();
    });

    it('is no toggle without the prop, and keeps the aria-pressed of the caller', () => {
      const { rerender } = render(<Button>Save</Button>);
      expect(screen.getByRole('button')).not.toHaveAttribute('aria-pressed');
      rerender(<Button aria-pressed>Save</Button>);
      expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('loading state', () => {
    it('marks the button aria-disabled and busy, not natively disabled, when loading', () => {
      render(<Button isLoading>Save</Button>);
      const btn = screen.getByRole('button');
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('aria-busy', 'true');
      expect(btn).not.toBeDisabled();
    });

    it('swaps the label for loadingLabel while loading', () => {
      const { rerender } = render(<Button loadingLabel="Saving">Save</Button>);
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
      rerender(<Button isLoading loadingLabel="Saving">Save</Button>);
      expect(screen.getByRole('button', { name: 'Saving' })).toBeInTheDocument();
    });

    it('stays focusable when loading', async () => {
      const user = userEvent.setup();
      render(<Button isLoading>Save</Button>);
      await user.tab();
      expect(screen.getByRole('button')).toHaveFocus();
    });

    it('does not fire onClick when loading', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button isLoading onClick={onClick}>
          Save
        </Button>,
      );
      await user.click(screen.getByRole('button'));
      screen.getByRole('button').focus();
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
      expect(onClick).not.toHaveBeenCalled();
    });

    it('does not submit the form when loading', async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
      render(
        <form onSubmit={onSubmit}>
          <Button type="submit" isLoading>
            Save
          </Button>
        </form>,
      );
      await user.click(screen.getByRole('button'));
      screen.getByRole('button').focus();
      await user.keyboard('{Enter}');
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('submits the form when not loading', async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
      render(
        <form onSubmit={onSubmit}>
          <Button type="submit">Save</Button>
        </form>,
      );
      await user.click(screen.getByRole('button'));
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it('keeps native disabled when both disabled and loading', () => {
      render(
        <Button disabled isLoading>
          Save
        </Button>,
      );
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('shows spinner icon when loading', () => {
      const { container } = render(<Button isLoading>Save</Button>);
      expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    });

    it('still shows children text when loading', () => {
      render(<Button isLoading>Save</Button>);
      expect(screen.getByText('Save')).toBeInTheDocument();
    });
  });

  describe('disabled state', () => {
    it('disables button when disabled prop is true', () => {
      render(<Button disabled>Disabled</Button>);
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('does not fire onClick when disabled', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button disabled onClick={onClick}>
          Disabled
        </Button>,
      );
      await user.click(screen.getByRole('button'));
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  it('applies fullWidth class', () => {
    render(<Button fullWidth>Full</Button>);
    expect(screen.getByRole('button').className).toContain('w-full');
  });

  it('does not apply w-full by default', () => {
    render(<Button>Normal</Button>);
    expect(screen.getByRole('button').className).not.toContain('w-full');
  });

  it('applies custom className', () => {
    render(<Button className="extra">btn</Button>);
    expect(screen.getByRole('button').className).toContain('extra');
  });

  it('passes through HTML button attributes', () => {
    render(
      <Button type="submit" name="submit-btn">
        Submit
      </Button>,
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('type', 'submit');
    expect(btn).toHaveAttribute('name', 'submit-btn');
  });

  it('animates the press through the scale property, not transform', () => {
    render(<Button>Press</Button>);
    const cls = screen.getByRole('button').className;
    expect(cls).toMatch(/transition-\[[^\]]*scale[^\]]*\]/);
    expect(cls).not.toMatch(/transition-\[[^\]]*transform/);
    expect(cls).toContain('press-scale');
  });
});

describe('buttonClasses', () => {
  it('gives a Link the same pill primary classes as Button', () => {
    render(<Button>Go</Button>);
    const cls = buttonClasses({ className: 'shrink-0' });
    expect(cls).toContain('rounded-full');
    expect(cls).toContain('bg-accent-aqua');
    expect(cls).toContain('shrink-0');
    expect(cls.split(' ')).toEqual(expect.arrayContaining(screen.getByRole('button').className.split(' ').filter((c) => c !== 'px-4')));
  });
});
