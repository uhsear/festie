import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T10 day-of large text', () => {
  it('the empty "Where to?" list sits inside a ScrollView, and every text of the guide has a cap', () => {
    const list = read('components/guide/WhereToSheet.tsx');
    const empty = list.indexOf('<Text style={styles.empty}');
    expect(empty).toBeGreaterThan(list.indexOf('<ScrollView style={styles.list}'));
    expect(empty).toBeLessThan(list.lastIndexOf('</ScrollView>'));
    for (const file of ['GuidePanel', 'GuideRing', 'GuideRowArrow', 'WhereToSheet']) {
      const texts = read(`components/guide/${file}.tsx`).match(/<Text\b[^>]*>/g)!;
      // The two units sit inside the number and take its cap.
      expect(texts.filter((tag) => !tag.includes('maxFontSizeMultiplier=') && !tag.includes('styles.unit')), file).toEqual([]);
    }
  });

  it('festival-mode name wraps and caps instead of shrinking', () => {
    const src = read('app/festival-mode.tsx');
    expect(src).not.toContain('minimumFontScale={0.7}');
    expect(src).toContain("typeScaleCap('title')");
    expect(src).toContain('useLargeText()');
  });
});
