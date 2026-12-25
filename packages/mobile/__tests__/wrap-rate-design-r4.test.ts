import { describe, it, expect } from 'vitest';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import { read } from './read-source';

describe('wrap and rate design sweep round 4 source guards', () => {
  const wrap = read('app/wrap.tsx');
  const rate = read('app/rate.tsx');
  const crewPoster = read('components/CrewWrapPoster.tsx');
  const cardPoster = read('components/wrap/WrapCardPoster.tsx');

  it('the Crew Wrap tab refetches on focus and its poster carries the byline', () => {
    expect(wrap).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*if \(!crewId\) return;/);
    expect(wrap.match(/byline=\{byline\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(crewPoster).toContain('crewWrapPoster({ crewName, festivalName, wrap, showMoney, byline })');
  });

  it('wrap and rate show the festival load error, not "Select a festival first"', () => {
    expect(wrap).toContain('festivalLoadState(');
    expect(rate).toContain('festivalLoadState(');
  });

  it('the memory quote is clamped', () => {
    expect(cardPoster).toContain('wrapCardPoster({ card, festivalName, byline, handle })');
    const quote = { text: 'I will never forget this one. '.repeat(200), by: 'Nala' };
    const { texts, logo } = wrapCardPoster({ card: { kind: 'memory', kicker: '', headline: 'Nala', quote }, festivalName: 'Coachella' });
    const act = texts.findIndex((t) => t.t === 'Nala');
    expect(texts[act - 1]!.t).toMatch(/…$/);
    expect(texts[act - 1]!.base).toBeLessThan(texts[act]!.base - texts[act]!.s * 0.7);
    expect(texts[act]!.base).toBeLessThan(logo.y);
  });

  it('copy: US spelling, Crew Wrap casing, one loved-it phrase', () => {
    expect(crewPoster).not.toMatch(/favourite/i);
    const words = read('../shared/src/utils/crewWrapPoster.ts');
    expect(words).not.toMatch(/favourite/i);
    expect(words).toContain('lovedShareLabel(set.count, wrap.memberCount)');
    expect(words).toContain('label: lovedTogetherLabel(count)');
    expect(wrap).toContain('${COPY.wrap.crewName} is still empty');
    expect(wrap).toContain('title: COPY.wrap.name');
  });

  it('rate has Back, an announced finish and a 480 wide column', () => {
    expect(rate).toContain('label="Back"');
    expect(rate).toContain('announceForAccessibility');
    expect(rate).toContain('maxWidth: 480');
  });

  it('hero number is capped for Dynamic Type, stage cell only shows a real stage, switch rows are 44pt', () => {
    expect(wrap).toContain("maxFontSizeMultiplier={typeScaleCap('display-xl')}");
    expect(wrap).not.toContain("|| 'Stage'");
    expect(wrap.match(/accessibilityRole="switch"/g)).toHaveLength(2);
    expect(wrap.match(/minHeight: 44,\n    flexDirection: 'row'/g)).toHaveLength(2);
  });
});
