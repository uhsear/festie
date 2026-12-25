import { describe, expect, it } from 'vitest';
import { formatSpan } from './formatSpan';

describe('formatSpan', () => {
  it.each([
    [0, '0 min', '0m'],
    [1, '1 min', '1m'],
    [40, '40 min', '40m'],
    [59, '59 min', '59m'],
    [60, '1 h', '1h'],
    [61, '1 h 1 min', '1h 1m'],
    [80, '1 h 20 min', '1h 20m'],
    [120, '2 h', '2h'],
  ])('%i minutes reads "%s", short "%s"', (minutes, long, short) => {
    expect(formatSpan(minutes)).toBe(long);
    expect(formatSpan(minutes, { short: true })).toBe(short);
  });
});
