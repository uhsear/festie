import { describe, expect, it } from 'vitest';
import { buildOverlapBreakdown } from '@festie/shared/utils/crewNudges';
import { clusterLabel } from '@festie/shared/utils/crewSuggestions';
import { read } from './read-source';

describe('set card crew cluster wording', () => {
  it('never calls a maybe-only crew member "going"', () => {
    expect(clusterLabel('this', 1, buildOverlapBreakdown([{ priority: 'maybe' }]))).toBe('1 crew member picked this: 1 maybe');
    const card = read('components/SetCardMobile.tsx');
    expect(card).toContain("const a11yLabel = clusterLabel('this', count, breakdown);");
    expect(card).toContain('const countLabel = `${count} picked`;');
  });

  it('reads no whole roster, so a crew mate pick on another set does not redraw the card', () => {
    expect(read('components/SetCardMobile.tsx')).not.toMatch(/=> s\.allProfiles\)/);
  });
});
