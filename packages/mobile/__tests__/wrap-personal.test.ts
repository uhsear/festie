import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('personal wrap tab and empty-state source guards', () => {
  const wrap = read('app/wrap.tsx');

  it('decides the opening tab per wrap, keeps it across refetches and lets a tap win', () => {
    expect(wrap).toContain('decideOpenOnCrew(p?.key === wrapKey ? p.openOnCrew : null, res)');
    expect(wrap).toContain("const shownTab = !tabChosen && loaded?.key === wrapKey && loaded.openOnCrew ? 'crew' : tab;");
    expect(wrap).toMatch(/setTab\(next\);\s+setTabChosen\(true\);/);
  });

  it('an archived empty wrap has no button: the Crew tab above is the way to the Crew Wrap', () => {
    expect(wrap).toContain('title={COPY.wrap.emptyEnded.title}');
    expect(wrap).not.toContain('COPY.wrap.emptyEnded.cta');
  });

  it('offers a write only when the festival is known to be live', () => {
    expect(wrap).toMatch(/archived === false\s+\? \{ label: COPY\.wrap\.empty\.cta,/);
    expect(wrap).toContain('const rateNext = archived === false && toRate > 0;');
    expect(wrap.match(/archived === false/g)).toHaveLength(5);
  });

  it('the row under the cards goes to Rate while sets are left, else to the caught list', () => {
    expect(wrap).toMatch(/rateNext\s+\? \{ pathname: '\/rate',[^\n]*\s+: \{ pathname: '\/caught',/);
    // The row has the name of the page it opens, and is not there when that page is empty for good.
    expect(wrap).toContain("{rateNext ? 'Rate your night' : CAUGHT_COPY.title}");
    expect(wrap).toMatch(/\{caughtStaysEmpty\(data, archived\) \? null : \(\s*<AppPressable\s+style=\{styles\.nextRow\}/);
  });

  it('a rated row keeps its room for the artist: the stage gives way beside it and goes below it at large text', () => {
    const row = wrap.slice(wrap.indexOf('Everything you rated</SectionLabel>'), wrap.indexOf('allSorted.length > RATED_PREVIEW_ROWS'));
    expect(row).toMatch(/style=\{\[styles\.allStage, !largeText && styles\.allStageBeside\]\}\s+numberOfLines=\{largeText \? undefined : 1\}\s+maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/);
    expect(row).toMatch(/<View style=\{styles\.allCell\}>\s*<Text style=\{styles\.allArtistText\} numberOfLines=\{largeText \? undefined : 2\}[^]*?<\/Text>\s*\{largeText \? stage : null\}\s*<\/View>\s*\{largeText \? null : stage\}/);
    expect(wrap).toMatch(/allCell: \{ flex: 1 \}/);
    expect(wrap).toMatch(/allStageBeside: \{ flexShrink: 1, maxWidth: '40%' \}/);
    // The word of the rating stands before the name, so it may not outgrow it.
    expect(wrap).toContain('maxFontSizeMultiplier={compact ? MAX_FONT_SCALE : undefined}');
  });
});
