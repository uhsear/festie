import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { WrapCard } from '@festie/shared/types';

vi.mock('motion/react', () => ({
  useReducedMotion: () => true,
  motion: { span: (p: Record<string, unknown>) => <span data-testid="confetti-piece" {...{ className: p.className as string }} /> },
}));

import WrapCarousel, { DESKTOP_POSTER_WIDTH, SIDE_SCALE, desktopPosterWidth, sideOverlap } from './WrapCarousel';

const cards: WrapCard[] = [
  { kind: 'plan', kicker: 'YOUR PLAN', headline: '3 sets planned' },
  { kind: 'top', kicker: 'YOUR TOP SETS', headline: 'Artist One' },
  { kind: 'summary', kicker: 'FESTIVAL WRAP', headline: '4.0 hours of music' },
];

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
});

describe('WrapCarousel', () => {
  it('keeps a scaled side poster from reaching into the active poster', () => {
    for (const width of [270, 360, DESKTOP_POSTER_WIDTH]) {
      const insetPerSide = (width * (1 - SIDE_SCALE)) / 2;
      expect(2 * sideOverlap(width)).toBeLessThanOrEqual(insetPerSide + 1e-9);
    }
  });

  it('sizes the desktop poster to the viewport height, within 270 and 480', () => {
    expect(desktopPosterWidth(1200)).toBe(DESKTOP_POSTER_WIDTH);
    expect(desktopPosterWidth(720)).toBe(281);
    expect(desktopPosterWidth(300)).toBe(270);
  });

  it('moves the current card with next and previous', () => {
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    const dots = screen.getAllByRole('button', { name: /, card \d of 3$/ });
    expect(dots.map((d) => d.getAttribute('aria-current'))).toEqual(['true', null, null]);
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
    expect(screen.getAllByRole('button', { name: /, card \d of 3$/ })[1]!.getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Previous card' }));
    expect(screen.getAllByRole('button', { name: /, card \d of 3$/ })[0]!.getAttribute('aria-current')).toBe('true');
  });

  it('does not crash when the card list shrinks under the current card', () => {
    const { rerender } = render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
    rerender(<WrapCarousel cards={cards.slice(0, 2)} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    expect(screen.getByText('Card 2 of 2, Your top sets')).toBeInTheDocument();
  });

  it('announces the current card and keeps focus on a nav button that reaches its end', () => {
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    expect(screen.getByText('Card 1 of 3, Your plan')).toHaveAttribute('aria-live', 'polite');
    const next = screen.getByRole('button', { name: 'Next card' });
    next.focus();
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText('Card 3 of 3, Festival wrap')).toBeInTheDocument();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).not.toBeDisabled();
    expect(next).toHaveFocus();
  });

  it('shares the current card node', () => {
    const onShare = vi.fn();
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={onShare} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Share this card' }));
    expect(onShare).toHaveBeenCalledTimes(1);
    const [node, index] = onShare.mock.calls[0]!;
    expect(index).toBe(1);
    expect((node as HTMLElement).textContent).toContain('Artist One');
  });

  it('gives every poster a text alternative for screen readers', () => {
    const { container } = render(
      <WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />,
    );
    const imgs = container.querySelectorAll('figure > [role="img"]');
    expect(imgs).toHaveLength(3);
    imgs.forEach((img) => expect(img.getAttribute('aria-label')).toContain('Coachella Festival Wrap'));
  });

  it('centres a 480 px active poster between two side cards on desktop', () => {
    const original = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1200 });
    try {
      const { container } = render(
        <WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />,
      );
      const slides = container.querySelectorAll<HTMLElement>('[aria-roledescription="slide"]');
      expect(slides).toHaveLength(3);
      expect(slides[0]!.style.width).toBe('480px');
      expect(slides[0]!.style.transform).toBe('');
      expect(slides[1]!.style.transform).toBe('scale(0.8)');
      expect(slides[1]!.style.opacity).toBe('0.6');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: original });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
  });

  it('names the dots by kicker and marks the section as a carousel', () => {
    const { container } = render(
      <WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />,
    );
    expect(container.querySelector('section')!.getAttribute('aria-roledescription')).toBe('carousel');
    expect(screen.getByRole('button', { name: 'Your top sets, card 2 of 3' })).toBeTruthy();
  });

  it('moves to a side poster when it is clicked on desktop', () => {
    const original = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    try {
      const { container } = render(
        <WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />,
      );
      const slides = container.querySelectorAll<HTMLElement>('[aria-roledescription="slide"]');
      fireEvent.click(slides[1]!);
      expect(screen.getAllByRole('button', { name: /, card \d of 3$/ })[1]!.getAttribute('aria-current')).toBe('true');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: original });
    }
  });

  it('insets and caps the Share button like the nav row, and prints the caption once', () => {
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    const wrapper = screen.getByRole('button', { name: 'Share this card' }).parentElement!;
    expect(wrapper).toHaveClass('mx-auto', 'w-full', 'max-w-lg', 'px-6');
    expect(screen.getAllByText('This is the image you will share')).toHaveLength(1);
  });

  it('keeps the dots and arrows on one line', () => {
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    const row = screen.getByRole('button', { name: 'Next card' }).parentElement!;
    expect(row).not.toHaveClass('flex-wrap');
  });

  it('caps the poster width below desktop at the desktop poster width', () => {
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(768);
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 768 });
    render(<WrapCarousel cards={cards} festivalName="Coachella" byline={null} sharing={false} onShare={vi.fn()} />);
    const poster = screen.getAllByRole('img')[0]!;
    expect(poster.style.width).toBe(`${DESKTOP_POSTER_WIDTH}px`);
    clientWidth.mockRestore();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
  });
});
