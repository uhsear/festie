import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('admin festival-links and festival-map deferrals', () => {
  it('counts typed, unapplied coordinates as unsaved edits', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).toMatch(/const dirty = touched \|\| .*\|\| pendingCoords;/);
  });

  it('names the festival-links header as the festival artists', () => {
    expect(read('app/admin/festival-links.tsx')).toContain("const HEADER_TITLE = 'Festival artists'");
  });

  it('draws the schedule search row on the input border', () => {
    const src = read('components/schedule/styles.ts');
    expect(src).toMatch(/searchRow: \{[^}]*border\.input/s);
  });
});
