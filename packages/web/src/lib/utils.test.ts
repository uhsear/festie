import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('joins strings', () => {
    expect(cn('a', 'b c')).toBe('a b c');
  });

  it('drops false, null, undefined, 0 and empty strings', () => {
    expect(cn('a', false, null, undefined, 0, '', 'b')).toBe('a b');
  });

  it('flattens nested arrays and readonly tuples', () => {
    const tuple = ['px-2', 'py-1'] as const;
    expect(cn(['a', ['b', false, ['c']]], tuple, 'd')).toBe('a b c px-2 py-1 d');
  });

  it('lets the later Tailwind class win a conflict', () => {
    expect(cn('px-2 py-1', ['px-4'])).toBe('py-1 px-4');
  });

  it('returns an empty string for no usable input', () => {
    expect(cn()).toBe('');
    expect(cn(false, null, [])).toBe('');
  });
});
