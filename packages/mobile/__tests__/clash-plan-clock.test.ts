import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Without a clock that ticks a plan can name a leaving time that has passed.
describe('every clash plan on the phone gets the clock', () => {
  it('in the set sheet', () => {
    expect(read('app/set/[setId].tsx')).toMatch(/<ClashPrompt[^>]*?\bnowMs=\{nowMs\}/);
    expect(read('components/ClashPrompt.tsx')).toMatch(/buildLeaveAtPlan\(\{[^}]*\bnowMs,/);
  });
  it('in the question itself, which ends with the first of the two sets', () => {
    expect(read('components/ClashPrompt.tsx')).toContain('undecidedClashes(currentSet, allConflicts, { days, timeZone, nowMs })');
  });
  it('on the clash cards of Picks', () => {
    expect(read('components/ClashCards.tsx')).toMatch(/const now = useNow\(\);\s*const resolver = useClashResolver\(now\);/);
  });
});
