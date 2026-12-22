import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf8');

// A replace into the tabs from a link screen stacks a second copy of all five tabs, and tab links stop working.
describe('link screens return to the open tabs', () => {
  it.each(['app/cards.tsx', 'app/timeline.tsx', 'app/find.tsx', 'app/f/[slug].tsx', 'app/join/[code].tsx'])('%s', (file) => {
    const src = read(file);
    expect(src).toMatch(/<TabsRedirect |router\.dismissTo\(/);
    expect(src).not.toMatch(/<Redirect |router\.replace\((\{ pathname: )?'\/\(tabs\)/);
  });
});
