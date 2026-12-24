import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('T13 tabs, picks, wrap, account and clash words', () => {
  it('tab layout no longer uses the star for Picks', () => {
    expect(read('app/(tabs)/_layout.tsx')).not.toContain("'star'");
    expect(read('app/(tabs)/_layout.web.tsx')).not.toContain('star');
  });
  it('no screen in either app draws an icon-font star: the star means Must, drawn by the priority symbols', () => {
    const sources = (dir: string) =>
      (readdirSync(join(root, dir), { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
        .map((f) => join(dir, f));
    const phone = [...sources('app'), ...sources('components')].filter((f) => /['"]star(-outline|-half)?['"]/.test(read(f)));
    const web = sources('../web/src').filter((f) => /import\s*\{[^}]*\bStar\b[^}]*\}\s*from\s*'lucide-react'/.test(read(f)));
    expect([...phone, ...web]).toEqual([]);
  });
  it('each tab draws the outline at rest and the solid cut when selected, tinted by the bar', () => {
    const src = read('app/(tabs)/_layout.tsx');
    for (const icon of ['lineup', 'picks', 'crew', 'map', 'more']) {
      expect(src).toContain(`default: require('../../assets/tabs/${icon}-line.png'), selected: require('../../assets/tabs/${icon}-solid.png')`);
    }
    // iOS draws the resting icon in its own white without this, because Stage sets no iconColor.
    expect(src).toContain('<NativeTabs.Trigger.Icon src={route.icon} renderingMode="template" />');
  });
  it('PhaseHomeActions uses no star, sparkles or "Find each other"', () => {
    const src = read('components/PhaseHomeActions.tsx');
    expect(src).not.toContain("'star'");
    expect(src).not.toContain("'sparkles'");
    expect(src).not.toContain('Find each other');
  });
  it('account says "Sign out", never "Sign Out"', () => {
    expect(read('app/(tabs)/account.tsx')).not.toContain('Sign Out');
  });
  it('ClashPrompt uses the shared clash copy', () => {
    const src = read('components/ClashPrompt.tsx');
    expect(src).toContain('clashPromptCopy');
    expect(src).not.toContain('You have a conflict');
  });
});
