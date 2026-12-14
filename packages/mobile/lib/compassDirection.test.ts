import { describe, it, expect } from 'vitest';
import { describeDirection } from './compassDirection';

describe('describeDirection', () => {
  it('names the relative sector and the cardinal heading', () => {
    expect(describeDirection(0, 'N')).toBe('Straight ahead, north');
    expect(describeDirection(300, 'NE')).toBe('Ahead and to your left, north-east');
    expect(describeDirection(90, 'E')).toBe('To your right, east');
    expect(describeDirection(180, 'S')).toBe('Behind you, south');
  });
  it('wraps at the north seam', () => {
    expect(describeDirection(359, 'N')).toBe('Straight ahead, north');
    expect(describeDirection(22, 'N')).toBe('Straight ahead, north');
    expect(describeDirection(23, 'N')).toBe('Ahead and to your right, north');
  });
  it('drops the cardinal when unknown and returns nothing without an angle', () => {
    expect(describeDirection(270, null)).toBe('To your left');
    expect(describeDirection(NaN, 'N')).toBe('');
  });
});
