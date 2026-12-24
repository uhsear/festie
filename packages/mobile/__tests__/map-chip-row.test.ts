// Source-level guards for the map's amenity chip row and pin push (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const map = read('components/OfflineMap.tsx');
const styleOf = (name: string) => map.match(new RegExp(` {2}${name}: \\{[^}]*\\}`))![0];

describe('map chip row', () => {
  it('fades each edge that hides a chip, level with the chips', () => {
    const row = map.slice(map.indexOf('style={styles.chipRow}'), map.indexOf('<View style={styles.mapArea}>'));
    expect(row).toContain('{...chipScroll.scrollProps}');
    expect(row).toContain('<EndFade side="left" visible={chipScroll.less} bottom={t.spacing[2]} />');
    expect(row).toContain('<EndFade visible={chipScroll.more} bottom={t.spacing[2]} />');
    expect(styleOf('chipRowContent')).toContain('paddingBottom: t.spacing[2]');
  });

  it('packs five chips into a 430 pt screen, with no scroll left over after the last one', () => {
    expect(styleOf('chipRowContent')).toContain('gap: t.spacing[1]');
    expect(styleOf('chipRowContent')).toContain('paddingRight: t.spacing[2]');
    expect(styleOf('chip')).toContain('paddingHorizontal: t.spacing[1]');
    expect(styleOf('chip')).toContain('minHeight: 44');
  });

  it('tells the map document when it is the editor, so no pin is hidden there', () => {
    expect(map).toContain('window.__festieSetMapData(${mapDataJson}, ${inEditor}); true;');
  });
});
