// The Lineup title gets a row of its own on narrow phones and at large text; every other header stays one row.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('stacked screen header', () => {
  it('is opt-in: the actions and bell wrap under a full-width title', () => {
    const header = read('components/ScreenHeader.tsx');
    expect(header).toContain('actionsBelow = false');
    expect(header).toContain('style={[styles.row, actionsBelow && styles.rowWrapped,');
    expect(header).toContain('style={[styles.right, actionsBelow && styles.rightBelow]}');
    expect(header).toMatch(/rowWrapped: \{\s*flexWrap: 'wrap',/);
    expect(header).toMatch(/rightBelow: \{\s*flexBasis: '100%',\s*justifyContent: 'flex-end',/);
  });

  it('only the Lineup asks for it, and only while the Now pill is drawn', () => {
    const root = join(__dirname, '..');
    const passing = ['app', 'components'].flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.tsx'))
        .map((name) => join(dir, name).replaceAll('\\', '/'))
        .filter((path) => path !== 'components/ScreenHeader.tsx' && read(path).includes('actionsBelow')),
    );
    expect(passing).toEqual(['app/(tabs)/index.tsx']);
    expect(read('app/(tabs)/index.tsx')).toContain(
      "actionsBelow={(largeText || width < 375) && !!headerActions && phase !== 'post'}",
    );
  });
});
