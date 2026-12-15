// Source-level guard for R6gaps-19: every sheet and dialog backdrop uses the one scrim token, not a per-file shade step.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const SCRIM_FILES = [
  'components/SheetShell.tsx',
  'components/DialogShell.tsx',
  'app/(auth)/register.tsx',
  'app/(auth)/complete-signup.tsx',
];

describe('scrim token', () => {
  it.each(SCRIM_FILES)('%s draws its backdrop with t.colors.scrim', (file) => {
    const src = read(file);
    expect(src).toContain('backgroundColor: t.colors.scrim');
    expect(src).not.toMatch(/backgroundColor: t\.colors\.shade\[(9|10)\]/);
  });
});
