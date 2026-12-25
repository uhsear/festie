import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Without the clock a plan can name a leaving time that has passed, and nothing else would fail.
describe('every clash plan on the phone gets the clock', () => {
  it('in the set sheet', () => {
    expect(read('app/set/[setId].tsx')).toMatch(/<ClashPrompt[^>]*?\bnowMs=\{nowMs\}/);
    expect(read('components/ClashPrompt.tsx')).toMatch(/buildLeaveAtPlan\(\{[^}]*\bnowMs,/);
  });
  it('on the clash cards of Picks', () => {
    expect(read('components/ClashCards.tsx')).toMatch(/const now = useNow\(\);\s*const resolver = useClashResolver\(now\);/);
  });
});
