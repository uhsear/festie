import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// A commented-out guard must not satisfy a guard assertion.
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir)).flatMap((n) => {
    const rel = `${dir}/${n}`;
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : /\.tsx?$/.test(n) ? [rel] : [];
  });

describe('T60 consistency', () => {
  it('friend-picks says Sign in and Create account', () => {
    const src = read('app/friend-picks.tsx');
    expect(src).not.toContain('"Log in"');
    expect(src).not.toContain('"Sign up"');
  });
  it('the crew top picks card uses the shared Wrap label', () => {
    expect(code('components/crew/CrewTopPicksCard.tsx')).toContain('COPY.wrap.open');
  });
  it('Wrap pending states use the shared copy and the 64px hero icon on both platforms', () => {
    const mobile = code('app/wrap.tsx');
    const web = readFileSync(join(root, '../web/src/routes/wrap.tsx'), 'utf8');
    for (const key of ['pending', 'empty']) {
      expect(mobile).toContain(`COPY.wrap.${key}.title`);
      expect(web).toContain(`COPY.wrap.${key}.title`);
    }
    expect(mobile).not.toMatch(/coming soon|Nothing to wrap yet/);
    expect(web).not.toMatch(/coming soon|Nothing to wrap yet/);
    expect(mobile).toContain('t.iconSize.hero');
    expect(web).toContain('w-16! h-16!');
  });
  it('grid starts a festival load when a deep link lands before the catalogue', () => {
    expect(code('app/grid.tsx')).toMatch(/\bif \(!currentFestival && festivals\.length === 0 && !isLoading && !error\)\s*\{\s*loadFestivals\(\)/);
  });
  it('only AppSwitch imports Switch from react-native', () => {
    const offenders = [...walk('app'), ...walk('components')].filter((f) => {
      if (f === 'components/AppSwitch.tsx') return false;
      return /import\s*\{[^}]*\bSwitch\b[^}]*\}\s*from\s*'react-native'/.test(read(f));
    });
    expect(offenders).toEqual([]);
  });
});
