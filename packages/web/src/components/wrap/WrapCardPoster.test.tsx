import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WrapCard } from '@festie/shared/types';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import WrapCardPoster from './WrapCardPoster';

const card: WrapCard = {
  kind: 'top',
  kicker: 'YOUR TOP SETS',
  headline: 'Artist One',
  sub: '#1 of 3 sets you rated',
  lead: { name: 'Artist One', label: 'My top set, rated Fire' },
  folds: [
    {
      rows: [
        { name: 'Artist Two', line: 'Tent · Sat', rating: 4 },
        { name: 'Artist Three', line: 'Main Stage · Sun', rating: 3 },
      ],
    },
  ],
};

const words = (el: HTMLElement) => el.textContent!.replace(/\s+/g, ' ');
const texts = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('[data-face]'));

describe('WrapCardPoster', () => {
  it('renders owner, festival, headline, label and rows', () => {
    render(<WrapCardPoster card={card} festivalName="Coachella" handle="@asir" byline="@asir · Apr 24 – Apr 26, 2026" />);
    expect(screen.getByText('@asir’s festival')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Festie' })).toBeTruthy();
    expect(screen.getAllByText('Artist One').length).toBe(1);
    expect(screen.getByText('My top set, rated Fire')).toBeTruthy();
    expect(screen.getByText('Coachella · Apr 24 – Apr 26, 2026')).toBeTruthy();
    expect(screen.getByText('Tent · Sat')).toBeTruthy();
  });

  it('left-aligns the root and never sets opacity on text', () => {
    const { container } = render(<WrapCardPoster card={card} festivalName="Coachella" />);
    expect((container.firstElementChild as HTMLElement).style.textAlign).toBe('left');
    const withOpacity = Array.from(container.querySelectorAll<HTMLElement>('*')).filter((el) => el.style.opacity !== '');
    expect(withOpacity).toEqual([]);
  });

  it('gives each rated row its sign and its word, in one ink', () => {
    const { container } = render(<WrapCardPoster card={card} festivalName="Coachella" />);
    const signs = container.querySelectorAll('[data-poster="rating"]');
    expect(signs).toHaveLength(2);
    signs.forEach((s) => expect(s).toHaveAttribute('aria-hidden', 'true'));
    signs.forEach((s) => expect(s).toHaveAttribute('stroke', '#ffffff'));
    expect(screen.getByText('Good')).toBeInTheDocument();
    expect(screen.getByText('Okay')).toBeInTheDocument();
  });

  it('draws the sign of each rating where the shared model puts it, at its size', () => {
    const { container } = render(<WrapCardPoster card={card} festivalName="Coachella" />);
    const { ratings, width } = wrapCardPoster({ card, festivalName: 'Coachella' });
    const signs = Array.from(container.querySelectorAll<SVGElement>('[data-poster="rating"]'));
    expect(signs.map((s) => s.classList.contains('lucide-smile'))).toEqual([true, false]);
    expect(signs.map((s) => s.classList.contains('lucide-thumbs-up'))).toEqual([false, true]);
    expect(ratings).toHaveLength(2);
    ratings.forEach((r, i) => {
      const { style } = signs[i]!;
      expect(style.position).toBe('absolute');
      const drawn = [style.left, style.top, signs[i]!.getAttribute('width'), signs[i]!.getAttribute('height')].map((v) => parseFloat(v!));
      [r.x, r.y, r.s, r.s].forEach((v, k) => expect(drawn[k]).toBeCloseTo((v * width) / 100, 3));
    });
  });

  it('keeps the facts on the top card and the clash card once, and does not repeat the lead', () => {
    const { rerender } = render(<WrapCardPoster card={{ ...card, dominant: { value: '#1', label: 'top set' } }} festivalName="Fest" />);
    expect(screen.queryByText('#1 of 3 sets you rated')).toBeNull();
    expect(screen.queryByText('top set')).toBeNull();
    const clash: WrapCard = {
      kind: 'clash', kicker: 'CLASHES SURVIVED', headline: 'You survived 2 clashes', dominant: { value: '2', label: 'clashes survived' },
      folds: [{ title: 'Hardest call', note: '15 min clash', rows: [{ name: 'A', line: '8:00 PM · Main' }, { name: 'B', line: '8:45 PM · Tent' }] }],
    };
    rerender(<WrapCardPoster card={clash} festivalName="Fest" />);
    for (const text of ['Hardest call', '15 min clash', 'A', 'B']) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText('clashes survived')).toBeInTheDocument();
  });

  it('draws the summary counts without boxes, and time and place on one line', () => {
    const summary: WrapCard = {
      kind: 'summary', kicker: 'FESTIVAL WRAP', headline: 'h', dominant: { value: '14.3', label: 'hours of music' },
      stats: [{ label: 'Planned', value: '23' }, { label: 'Rated', value: '0' }], folds: [{ title: 'Saturday', note: '8.3 hours', rows: [{ name: 'Kaskade', line: '10:31 PM · Kinetic Field' }] }],
    };
    const { container } = render(<WrapCardPoster card={summary} festivalName="Fest" />);
    expect(screen.getByText('23 planned')).toBeInTheDocument();
    expect(screen.getByText('10:31 PM · Kinetic Field')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/border: ?1px/);
  });

  it('cuts a 40-character handle and never the dates', () => {
    const handle = `@${'w'.repeat(40)}`;
    render(<WrapCardPoster card={card} festivalName="Coachella" handle={handle} byline={`${handle} · Aug 30 – Sep 2, 2027`} />);
    expect(screen.getByText(/^@w+…’s festival$/)).toBeInTheDocument();
    expect(screen.getByText('Coachella · Aug 30 – Sep 2, 2027')).toBeInTheDocument();
  });

  it('shows a long act name whole on two lines, with its stage, under the memory', () => {
    const name = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi)';
    const memory: WrapCard = { kind: 'memory', kicker: 'A MOMENT TO REMEMBER', headline: name, place: 'Kinetic Field · Sat', quote: { text: 'Best set', by: `${name} · Kinetic Field` } };
    const { container } = render(<WrapCardPoster card={memory} festivalName="Fest" />);
    const all = texts(container).map(words);
    const place = all.indexOf('Kinetic Field · Sat');
    expect(all.slice(place - 2, place).join(' ')).toBe(name);
    expect(all).toContain('“Best set”');
  });

  it('draws one number as the largest thing, in Clash 700, and one strip for each day', () => {
    const plan: WrapCard = {
      kind: 'plan', kicker: 'k', headline: 'h', dominant: { value: '6', label: 'sets planned' },
      folds: ['Friday', 'Saturday', 'Sunday'].map((title) => ({ title, note: '2 sets', rows: [{ name: `Act ${title}`, must: true }] })),
    };
    const { container } = render(<WrapCardPoster card={plan} festivalName="Coachella" />);
    const bySize = texts(container).sort((a, b) => parseFloat(b.style.fontSize) - parseFloat(a.style.fontSize));
    const big = bySize[0]!;
    expect(big.textContent).toBe('6');
    expect(parseFloat(big.style.fontSize)).toBeGreaterThanOrEqual(2 * parseFloat(bySize[1]!.style.fontSize));
    expect(big.style.fontWeight).toBe('700');
    expect(big.style.fontFamily).toContain('Clash Display');
    // Head, three days, pole and foot.
    expect(container.querySelectorAll('[data-poster="cloth"] path')).toHaveLength(6);
    expect(container.querySelectorAll('[data-poster="must"]')).toHaveLength(3);
    expect(container.innerHTML).not.toMatch(/gradient|font-weight: ?[89]00/i);
  });
});
