import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');

// Without the clock a plan can name a leaving time that has passed, and nothing else would fail.
describe('every clash plan on the website gets the clock', () => {
  it('in the set panel', () => {
    expect(read('DetailPanel.tsx')).toMatch(/<ClashPrompt[^>]*?\bnowMs=\{nowMs\}/);
  });
  it('on the clash cards of Picks', () => {
    expect(read('../../routes/picks.tsx')).toMatch(/<PickConflicts[^>]*?\bnowMs=\{nowMs\}/);
    expect(read('PickConflicts.tsx')).toContain('useClashResolver(nowMs)');
  });
});
