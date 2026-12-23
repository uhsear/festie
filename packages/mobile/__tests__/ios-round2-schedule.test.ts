// Source-level guards for the iOS round-2 schedule/sheet fixes. Mobile vitest
// runs in plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';


describe('iOS round 2 — schedule and set sheet (source-level guards)', () => {
  it('Schedule tab: guest pick saves locally without a sign-in redirect, TBA empty state offers Cards, Cards header cancels hPad', () => {
    const src = read('app/(tabs)/index.tsx');
    const handler = src.slice(src.indexOf('const handlePickChange'), src.indexOf('clearAllFilters'));
    expect(handler).not.toContain('if (!user)');
    expect(handler).not.toContain('router.push');
    expect(src).toContain('label: COPY.grid.openCards');
    expect(src).toContain('ListHeaderComponentStyle');
  });

  it('TBASection subtracts the section border from the inner width', () => {
    expect(read('components/TBASection.tsx')).toContain('t.spacing[4] * 4 + 2');
  });

  it('set sheet: the top inset clears the status bar only for a full-screen card, and link buttons keep the minimum target', () => {
    const src = read('app/set/[setId].tsx');
    expect(src).toContain('const topInset = openedAsCard ? Math.max(t.spacing[3], insets.top) : t.spacing[3];');
    expect(src).toContain('<ArtistLinkPill');
    const pill = read('components/ArtistLinkPill.tsx').match(/\bpill:\s*\{([^}]*)\}/s);
    expect(pill).not.toBeNull();
    expect(pill![1]).toContain('minHeight: t.minTarget');
  });

  it('DisplayWords applies the display word spacing and ScreenHeader uses it', () => {
    expect(read('components/DisplayWords.tsx')).toContain('wordSpacing.display');
    expect(read('components/ScreenHeader.tsx')).toContain('<DisplayWords');
  });

  it('join screen hides join actions for an invalid invite', () => {
    expect(read('app/join/[code].tsx')).toContain('inviteIsDead(inviteStatus)');
  });
});
