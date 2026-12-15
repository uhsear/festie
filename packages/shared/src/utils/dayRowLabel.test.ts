import { describe, it, expect } from 'vitest';
import { dayRowLabel } from './dayRowLabel';

describe('dayRowLabel', () => {
  it('adds the date to a bare weekday', () => {
    expect(dayRowLabel({ date: '2026-07-11', label: 'Saturday' })).toBe('Sat, Jul 11');
  });
  it('falls back to a weekday and date when the label is empty', () => {
    expect(dayRowLabel({ date: '2026-07-11', label: '' })).toBe('Sat, Jul 11');
  });
  it('keeps a label that already carries the date', () => {
    expect(dayRowLabel({ date: '2026-07-11', label: 'Saturday, Jul 11' })).toBe('Saturday, Jul 11');
  });
});
