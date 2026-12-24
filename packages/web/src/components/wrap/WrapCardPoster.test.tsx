import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WrapCard } from '@festie/shared/types';
import WrapCardPoster from './WrapCardPoster';

const card: WrapCard = {
  kind: 'top',
  kicker: 'YOUR TOP SETS',
  headline: 'Artist One',
  sub: '#1 of 3 sets you rated',
  rows: [
    { primary: 'Artist One', secondary: 'Main Stage', rating: 5 },
    { primary: 'Artist Two', secondary: 'Tent', rating: 4 },
  ],
};

describe('WrapCardPoster', () => {
  it('renders kicker, headline, byline and rows', () => {
    render(<WrapCardPoster card={card} festivalName="Coachella" byline="@asir · Apr 24 – Apr 26, 2026" />);
    expect(screen.getByText('My top sets')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Festie' })).toBeTruthy();
    expect(screen.getAllByText('Artist One').length).toBe(2);
    expect(screen.getByText('@asir · Apr 24 – Apr 26, 2026')).toBeTruthy();
    expect(screen.getByText('Tent')).toBeTruthy();
  });

  it('left-aligns the root and never sets opacity on text', () => {
    const { container } = render(<WrapCardPoster card={card} festivalName="Coachella" />);
    expect((container.firstElementChild as HTMLElement).style.textAlign).toBe('left');
    const withOpacity = Array.from(container.querySelectorAll<HTMLElement>('*')).filter((el) => el.style.opacity !== '');
    expect(withOpacity).toEqual([]);
  });

  it('keeps the facts under the flag, except on the top card, where the rows repeat them', () => {
    const { rerender } = render(<WrapCardPoster card={{ ...card, dominant: { value: '#1', label: 'top set' } }} festivalName="Fest" />);
    expect(screen.queryByText('#1 of 3 sets you rated')).toBeNull();
    expect(screen.queryByText('top set')).toBeNull();
    const clash: WrapCard = { kind: 'clash', kicker: 'CLASHES SURVIVED', headline: 'You survived 2 clashes', dominant: { value: '2', label: 'clashes survived' }, sub: 'Hardest call: A vs B' };
    rerender(<WrapCardPoster card={clash} festivalName="Fest" />);
    expect(screen.getByText('Hardest call: A vs B')).toBeInTheDocument();
    expect(screen.getByText('clashes survived')).toBeInTheDocument();
  });

  it('draws the summary counts without boxes, and time and place on one line', () => {
    const summary: WrapCard = { kind: 'summary', kicker: 'FESTIVAL WRAP', headline: 'h', stats: [{ label: 'Planned', value: '23' }], rows: [{ primary: 'Kaskade', secondary: 'Sat · Kinetic Field', time: '10:31 PM' }] };
    const { container } = render(<WrapCardPoster card={summary} festivalName="Fest" />);
    expect(screen.getByText('planned')).toBeInTheDocument();
    expect(screen.getByText('10:31 PM · Sat · Kinetic Field')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/border: ?1px/);
  });

  it('cuts a 40-character handle and never the dates', () => {
    const handle = `@${'w'.repeat(40)}`;
    render(<WrapCardPoster card={card} festivalName="Coachella" handle={handle} byline={`${handle} · Aug 30 – Sep 2, 2027`} />);
    expect(screen.getByText(handle)).toHaveStyle({ minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis' });
    expect(screen.getByText('· Aug 30 – Sep 2, 2027')).toHaveStyle({ flexShrink: '0' });
  });

  it('gives a long act name and its stage two lines under the memory', () => {
    const by = 'Skull Machine (Black Tiger Sex Machine x Kai Wachi) · Kinetic Field';
    const memory: WrapCard = { kind: 'memory', kicker: 'A MOMENT TO REMEMBER', headline: 'h', quote: { text: 'Best set', by } };
    render(<WrapCardPoster card={memory} festivalName="Fest" />);
    const style = screen.getByText(by).style;
    expect(style.webkitLineClamp).toBe('2');
    expect(style.whiteSpace).not.toBe('nowrap');
  });

  it('draws one band, one 360 px dominant object and at most five rows in Clash 700', () => {
    const six = { ...card, dominant: { value: '6', label: 'sets planned' }, rows: Array.from({ length: 6 }, (_, i) => ({ primary: `Act ${i}`, time: '8:00 PM' })) };
    const { container } = render(<WrapCardPoster card={six} festivalName="Coachella" />);
    expect(container.querySelectorAll('[data-poster="band"]').length).toBe(1);
    const dominant = container.querySelector<HTMLElement>('[data-poster="dominant"]')!;
    expect(dominant.textContent).toBe('6');
    expect(parseInt(dominant.style.fontSize, 10)).toBeGreaterThanOrEqual(360);
    expect(dominant.style.fontWeight).toBe('700');
    expect(dominant.style.fontFamily).toContain('Clash Display');
    expect(container.querySelectorAll('[data-poster="row"]').length).toBe(5);
    expect(container.innerHTML).not.toMatch(/radial-gradient|font-weight: ?[89]00/);
  });
});
