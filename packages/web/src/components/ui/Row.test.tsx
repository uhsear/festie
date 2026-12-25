import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SectionLabel from '../features/SectionLabel';
import { Card } from './Card';
import ClashNote from './ClashNote';
import QuietFact from './QuietFact';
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

  it('tints the whole row while it is selected', () => {
    const { container, rerender } = render(<Row name="Ana" selected onPress={vi.fn()} />);
    expect(container.firstElementChild).toHaveClass('bg-bg-chosen');
    rerender(<Row name="Ana" selected={false} onPress={vi.fn()} />);
    expect(container.firstElementChild).not.toHaveClass('bg-bg-chosen');
  });

  it('turns the arrow down only while its details are open', () => {
    const { rerender } = render(<Row name="Dates" expanded onPress={vi.fn()} />);
    expect(arrow(screen.getByRole('button'))).toHaveClass('rotate-90');
    rerender(<Row name="Dates" expanded={false} onPress={vi.fn()} />);
    expect(arrow(screen.getByRole('button'))).not.toHaveClass('rotate-90');
  });

  it('has a check sign only when it is the chosen one', () => {
    const check = (row: ReactElement) => render(row).container.querySelector('.lucide-check');
    expect(check(<Row name="English" chosen onPress={vi.fn()} />)).not.toBeNull();
    expect(check(<Row name="Spanish" onPress={vi.fn()} />)).toBeNull();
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
    // jsdom has no stylesheet, so a word that a class hides still counts as there.
    expect(screen.getByText('Not sent yet').closest('.hidden, .sr-only, .invisible, .opacity-0')).toBeNull();
    expect(screen.getByText('Leave')).toHaveClass('text-text-danger');
  });

  it('has a red rail for a person who needs help, and for nobody else', () => {
    const rail = (row: ReactElement) => render(row).container.querySelector('[style*="--color-accent-coral-strong"]');
    expect(rail(<Row name="Ana" second="Needs help" help />)).not.toBeNull();
    expect(rail(<Row name="Ben" />)).toBeNull();
  });

  it('keeps the place of the SOS button free on a phone page', () => {
    const row = (el: ReactElement) => render(el).container.firstElementChild!;
    expect(row(<Row name="Ana" sosSpace />)).toHaveClass('max-lg:pr-[76px]');
    expect(row(<Row name="Ana" />)).not.toHaveClass('max-lg:pr-[76px]');
  });

  it('reaches the edges of a card of rows, which cuts it at its corners', () => {
    const { container } = render(
      <Card rows>
        <Row name="Ana" />
      </Card>,
    );
    const card = container.firstElementChild as HTMLElement;
    expect(card).toHaveClass('overflow-hidden', 'px-4');
    expect(card.style.getPropertyValue('--row-bleed')).toBe('1rem');
    expect((card.firstElementChild as HTMLElement).style.marginInline).toContain('var(--row-bleed');
  });
});

describe('QuietFact', () => {
  it('says "about" only for an estimate', () => {
    render(
      <>
        <QuietFact about>6 min walk</QuietFact>
        <QuietFact>12 people</QuietFact>
      </>,
    );
    expect(screen.getByText('about 6 min walk')).toBeInTheDocument();
    expect(screen.getByText('12 people')).toBeInTheDocument();
  });
});

describe('SectionLabel', () => {
  it('puts its button beside the heading, not in its name', () => {
    render(<SectionLabel action={<button>See all</button>}>Your crew</SectionLabel>);
    expect(screen.getByRole('heading', { level: 3, name: 'Your crew' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See all' }).closest('h3')).toBeNull();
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
