import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('crew switcher festival headings', () => {
  const sheet = read('components/CrewSwitcherSheet.tsx');

  it('groups crews with the archived and the current festival, not the active list alone', () => {
    expect(sheet).toContain('const all = mergeFestivals(festivals, archivedFestivals, currentFestival);');
    expect(sheet).toContain('s.archivedFestivals');
  });

  it('gives the unknown group a heading only beside another group', () => {
    expect(sheet).toContain("(list.length > 1 ? 'Other festivals' : null)");
  });

  it('loads archived festivals on open only, so an unknown festival cannot loop', () => {
    expect(sheet).toMatch(/loadArchivedFestivals\(\)\.catch\([^\n]*captureException[^\n]*\n[^}]*\}\s*\}, \[visible\]\);/);
  });
});
