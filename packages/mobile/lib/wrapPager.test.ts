import { describe, expect, it } from 'vitest';
import { cardSettle } from './wrapPager';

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
