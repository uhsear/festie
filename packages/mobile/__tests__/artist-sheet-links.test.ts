import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('artist sheet name and links', () => {
  const host = () => read('components/ArtistSheetHost.tsx');

  it('prints a lone artist once, beside the title, only when the artist name is the title', () => {
    expect(host()).toContain('shown.artists.length === 1 && shown.artists[0]!.name === shown.title');
    expect(host()).toContain('<Avatar name={solo.name} image={solo.photo} size="md" decorative />');
  });

  it('draws links with ArtistLinkPill and says so when one cannot open', () => {
    expect(host()).toContain('<ArtistLinkPill');
    expect(host()).toContain(`showToast("Couldn't open that link.", { kind: 'error' })`);
    expect(host()).not.toMatch(/openURL\([^)]*\)\.catch\(\(\) => \{\}\)/);
  });

  it('leaves out the link that the Spotify logo row already opens, and any empty row', () => {
    expect(host()).toContain('.filter((link) => link.url !== attribution?.href)');
    expect(host()).toContain('links.length > 0 ?');
  });

  it('gives a link pill the minimum touch width and height', () => {
    const pill = read('components/ArtistLinkPill.tsx');
    expect(pill).toContain('minHeight: t.minTarget');
    expect(pill).toContain('minWidth: t.minTarget');
    expect(pill).not.toContain('numberOfLines');
  });

  it('keeps the links quieter than the Must, Want and Maybe buttons above them', () => {
    expect(read('components/set-detail/styles.ts')).toMatch(
      / {2}pickButtonText: \{\s*\.\.\.typeStyle\('label', 600\),\s*color: t\.colors\.text\.primary,/,
    );
    for (const file of ['components/ArtistSheetHost.tsx', 'app/set/[setId].tsx']) {
      expect(read(file), file).toMatch(/tyles\.pickButtonText, active && \{ color: activeInk \}\]\}\s*maxFontSizeMultiplier=\{PICK_FONT_SCALE\}/);
    }
    expect(read('components/ArtistLinkPill.tsx')).toMatch(/text: \{ \.\.\.typeStyle\('label', 500\), color: t\.colors\.text\.secondary \}/);
  });

  it('says so when nothing is known about an artist', () => {
    const host = read('components/ArtistSheetHost.tsx');
    expect(host).toContain('if (!artist.photo && !artist.genres?.length && !attribution && links.length === 0) {');
    expect(host).toContain('{COPY.artistSheet.empty}');
  });
});
