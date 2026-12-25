import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Info } from 'lucide-react';
import Notice from './Notice';

describe('Notice', () => {
  it.each([
    ['info', 'text-accent-aqua'],
    ['done', 'text-accent-aqua'],
    ['wait', 'text-accent-amber'],
    ['failed', 'text-text-danger'],
  ] as const)('gives the colour of %s to the sign alone', (tone, ink) => {
    const { container } = render(<Notice sign={Info} tone={tone} title="Title" text="Second line" />);
    expect(container.querySelector('svg')).toHaveClass(ink);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstElementChild).toHaveClass('bg-bg-card', 'border-border-edge', 'text-text-primary');
    expect(container.querySelectorAll(`.${ink}`)).toHaveLength(1);
    expect(screen.getByText('Second line')).toHaveClass('text-text-secondary');
  });

  it('closes with a button named Close, or with the name the caller gives', async () => {
    const onClose = vi.fn();
    const { rerender } = render(<Notice title="Title" onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<Notice title="Title" onClose={onClose} closeProps={{ label: 'Dismiss: Title' }} />);
    expect(screen.getByRole('button', { name: 'Dismiss: Title' })).toBeInTheDocument();
  });

  it('has no button without an action or onClose', () => {
    render(<Notice title="Title" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets two actions wrap, so large text never pushes the second one out of the card', () => {
    render(<Notice title="Title" action={<><button>Reload</button><button>Later</button></>} />);
    expect(screen.getByRole('button', { name: 'Later' }).parentElement).toHaveClass('flex', 'flex-wrap');
  });

  it('drops ground, line and corner when it is flat', () => {
    const { container } = render(<Notice flat title="Title" />);
    expect(container.firstElementChild!.className).not.toMatch(/\b(bg-|border|rounded|min-h-\[60px\])/);
  });
});
