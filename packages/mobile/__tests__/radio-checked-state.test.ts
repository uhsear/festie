import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const files = [
  'components/FirstRunIntro.tsx',
  'components/picks/PicksOrderRow.tsx',
  'components/picks/PicksBulkPanel.tsx',
  'components/SetReportSheet.tsx',
  'components/CrewStatus.tsx',
  'components/admin/ArtistMergePanel.tsx',
  'app/admin/artist-review.tsx',
];

describe('radio controls report checked', () => {
  for (const file of files) {
    it(`${file} sets checked, not selected, on radio items`, () => {
      const src = readFileSync(join(root, file), 'utf8');
      const radios = [...src.matchAll(/accessibilityRole="radio"[\s\S]{0,300}?accessibilityState=\{\{([^}]*)\}\}/g)];
      expect(radios.length).toBeGreaterThan(0);
      for (const m of radios) expect(m[1]).toMatch(/\bchecked\b/);
    });
  }

  it('first-run intro hardware Back steps back before exiting', () => {
    const src = readFileSync(join(root, 'components/FirstRunIntro.tsx'), 'utf8');
    expect(src).toContain('onRequestClose={handleBack}');
    expect(src).toMatch(/if \(index > 0\) goTo\(steps\[index - 1\]/);
  });
});
