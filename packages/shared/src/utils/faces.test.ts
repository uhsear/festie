import { describe, expect, it } from 'vitest';
import { faceStack, faceStackLabel } from './faces';

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` }));

describe('faceStack', () => {
  it('draws up to three people and no number', () => {
    expect(faceStack(people(0))).toEqual({ shown: [], more: null });
    expect(faceStack(people(1)).shown).toHaveLength(1);
    expect(faceStack(people(3))).toEqual({ shown: people(3), more: null });
  });

  it('draws two people and the rest from four on, never four discs', () => {
    expect(faceStack(people(4))).toEqual({ shown: people(2), more: '+2' });
    expect(faceStack(people(101)).more).toBe('+99');
    expect(faceStack(people(1000))).toEqual({ shown: people(2), more: '99+' });
  });

  it('speaks every name', () => {
    expect(faceStackLabel(people(4))).toBe('P1, P2, P3 and P4');
    expect(faceStackLabel([{ name: '' }])).toBe('User');
  });
});
