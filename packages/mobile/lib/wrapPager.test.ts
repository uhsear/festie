import { describe, expect, it } from 'vitest';
import { atSnapPoint, cardSettle } from './wrapPager';

describe('cardSettle', () => {
  it('ticks only when a different card comes to rest', () => {
    expect(cardSettle(1, 0, 3, false)).toBe('select');
    expect(cardSettle(0, 1, 3, false)).toBe('select');
    expect(cardSettle(1, 1, 3, false)).toBeNull();
  });

  it('celebrates the first arrival on the last card, then only ticks', () => {
    expect(cardSettle(3, 2, 3, false)).toBe('success');
    expect(cardSettle(3, 2, 3, true)).toBe('select');
    expect(cardSettle(3, 3, 3, true)).toBeNull();
  });

  it('celebrates a one-card wrap, which never changes card', () => {
    expect(cardSettle(0, 0, 0, false)).toBe('success');
  });
});

describe('atSnapPoint', () => {
  it('rejects a scroll end caught in mid-flight, which would tick, celebrate or move the card', () => {
    expect(atSnapPoint(2.6)).toBe(false);
    expect(atSnapPoint(1.4)).toBe(false);
  });

  it('accepts a rest on a card, with the pixel rounding Android leaves', () => {
    expect(atSnapPoint(0)).toBe(true);
    expect(atSnapPoint(2.99)).toBe(true);
    expect(atSnapPoint(3.01)).toBe(true);
  });
});
