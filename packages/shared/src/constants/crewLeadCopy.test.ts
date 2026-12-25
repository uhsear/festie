import { describe, expect, it } from 'vitest';
import { CREW_LEAD_COPY, comingLine } from './crewLeadCopy';

describe('comingLine', () => {
  it.each([
    [[], false, null],
    [[], true, 'You will be there'],
    [['jordan'], false, 'jordan will be there'],
    [['jordan', 'casey'], true, 'You, jordan and casey will be there'],
    [['jordan', 'casey', 'sam'], true, 'You, jordan and 2 others will be there'],
    [Array.from({ length: 1000 }, (_, i) => `p${i}`), false, 'p0, p1 and 998 others will be there'],
  ] as const)('%j, you: %s', (names, mine, line) => {
    expect(comingLine(names, mine)).toBe(line);
  });
});

it('names the one person you owe, and nobody when they are several', () => {
  expect([CREW_LEAD_COPY.money.owe('sam'), CREW_LEAD_COPY.money.owe()]).toEqual(['You owe sam', 'You owe']);
});
