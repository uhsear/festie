import { describe, expect, it } from 'vitest';
import { compareDefault, compareNames } from './collate';

const NAMES = [
  'Zeds Dead', 'zeds dead', 'Ålesund', 'Alesund', 'alesund', 'Émilie', 'Emilie', 'émilie', 'Ñandú', 'Nandu',
  '2 Chainz', '10 Years', '1 Giant Leap', '2chainz', 'Ørjan', 'Orjan', 'ÄÄÄ', 'aaa', 'AAA', 'Ibiza', 'ibiza',
  'Subtronics', 'subtronics', 'Wooli', 'Rezz', 'Excision', 'Kill Safe', 'Kill  Safe', 'Mad Dog', 'MAD DOG',
];

const sign = (n: number) => Math.sign(n);

describe('compareNames', () => {
  it('orders like localeCompare with base sensitivity, ties included', () => {
    for (const a of NAMES) {
      for (const b of NAMES) {
        expect(sign(compareNames(a, b)), `${a} vs ${b}`).toBe(sign(a.localeCompare(b, undefined, { sensitivity: 'base' })));
      }
    }
  });

  it('gives the same sorted list as localeCompare for accents, digits and case ties', () => {
    const viaLocale = [...NAMES].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    expect([...NAMES].sort(compareNames)).toEqual(viaLocale);
  });

  it('treats accent and case variants as equal', () => {
    expect(compareNames('Émilie', 'emilie')).toBe(0);
    expect(compareNames('Ålesund', 'ALESUND')).toBe(0);
    expect(compareNames('a', 'b')).toBeLessThan(0);
  });
});

describe('compareDefault', () => {
  it('orders like localeCompare with no options', () => {
    for (const a of NAMES) {
      for (const b of NAMES) {
        expect(sign(compareDefault(a, b)), `${a} vs ${b}`).toBe(sign(a.localeCompare(b)));
      }
    }
  });
});
