import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ClashNote from './ClashNote';
import Row from './Row';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const arrow = (el: HTMLElement) => el.querySelector('.lucide-chevron-right');

describe('Row', () => {
  it('draws the arrow only when it opens a page', () => {
    render(
      <>
        <Row name="Offline" to="/account" />
        <Row name="Ana" onPress={vi.fn()} />
        <Row name="Phone" />
      </>,
    );
    expect(arrow(screen.getByRole('link', { name: 'Offline' }))).not.toBeNull();
    expect(arrow(screen.getByRole('button', { name: 'Ana' }))).toBeNull();
    expect(screen.getByText('Phone').closest('a, button')).toBeNull();
  });

  it('keeps the button beside the words as a target of its own', () => {
    const open = vi.fn();
    const nudge = vi.fn();
    render(<Row name="Ana" second="Needs help" help onPress={open} action={<button onClick={nudge}>Nudge</button>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Nudge' }));
    expect(nudge).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Needs help'));
    expect(open).toHaveBeenCalledOnce();
  });

  it('is a check box in the select form', () => {
    const toggle = vi.fn();
    const { rerender } = render(<Row name="Ana" selected={false} onPress={toggle} />);
    expect(screen.getByRole('checkbox', { name: 'Ana' })).not.toBeChecked();
    fireEvent.click(screen.getByText('Ana'));
    expect(toggle).toHaveBeenCalledOnce();
    rerender(<Row name="Ana" selected onPress={toggle} />);
    expect(screen.getByRole('checkbox', { name: 'Ana' })).toBeChecked();
    rerender(<Row name="Ana" selected disabled onPress={toggle} />);
    expect(screen.getByRole('checkbox', { name: 'Ana' })).toBeDisabled();
  });

  it('says expanded, chosen, not sent and danger without colour alone', () => {
    render(
      <>
        <Row name="Dates" expanded onPress={vi.fn()} />
        <Row name="English" chosen onPress={vi.fn()} />
        <Row name="Tent" waiting />
        <Row name="Leave" tone="danger" onPress={vi.fn()} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Dates' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('Not sent yet')).toBeInTheDocument();
    expect(screen.getByText('Leave')).toHaveClass('text-text-danger');
  });
});

describe('ClashNote', () => {
  it('is a line of words, and a button only when it opens something', () => {
    const { rerender } = render(<ClashNote minutes={30} withName="Gamma" />);
    expect(screen.getByText('30 min clash with Gamma')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    const open = vi.fn();
    rerender(<ClashNote minutes={30} withName="Gamma" onPress={open} />);
    fireEvent.click(screen.getByRole('button', { name: '30 min clash with Gamma' }));
    expect(open).toHaveBeenCalledOnce();
  });
});
