import { describe, it, expect } from 'vitest';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import { read } from './read-source';

describe('wrap and rate design sweep round 5 source guards', () => {
  const wrap = read('app/wrap.tsx');
  const rate = read('app/rate.tsx');
  const crewPoster = read('components/CrewWrapPoster.tsx');
  const cardPoster = read('components/wrap/WrapCardPoster.tsx');

  it('rate remembers seen and missed per set, scrolls to the top and rates without a Saw it step', () => {
    expect(rate).toContain('Record<string, boolean>');
    expect(rate).not.toContain('seenId');
    expect(rate).toContain('scrollTo({ y: 0, animated: false })');
    expect(rate).not.toContain('label="Saw it"');
    expect(rate).toMatch(/<RatingButtons\s[^>]*initial=/);
    expect(rate).toContain("announceForAccessibility('Saved, next set')");
    expect(rate).toContain('text: `${index + 1} of ${data.sets.length}`');
  });

  it('rate drops a cleared rating from the rated count so All rated stays true to the saved ratings', () => {
    expect(rate).toContain('onCleared={() => setRatedIds(');
    expect(read('components/RatingButtons.tsx')).toContain('onCleared?.()');
  });

  it('rate puts Back left and Skip right in one row', () => {
    expect(rate.indexOf('label="Back"')).toBeLessThan(rate.indexOf('label="Skip"'));
    expect(rate).toContain('styles.navRow');
  });

  it('wrap names the load failure and keys the crew tab by crew and festival', () => {
    expect(wrap).toContain('mapErrorToUserMessage');
    expect(wrap).not.toMatch(/setError\((true|false)\)/);
    expect(wrap).toContain("key={`${data?.crew?.id ?? 'none'}|${festivalId}`}");
  });

  it('Show all toggles report expanded and return to the section heading', () => {
    expect(wrap.match(/accessibilityState=\{\{ expanded: showAll(Rated|Sets) \}\}/g)).toHaveLength(2);
    expect(wrap.match(/\.scrollTo\(\{ y: (ratedListY\b|seenListY\.current)/g)).toHaveLength(2);
  });

  it('crew wrap opens on the tab param, shares only with a loved set and cards only members with top sets', () => {
    expect(wrap).toContain("useState<'me' | 'crew'>(tabParam === 'crew' ? 'crew' : 'me')");
    // The canShare and ranked rules are tested in shared/src/utils/crewWrapPoster.test.ts.
    expect(wrap).toContain('const { hasData, canShare, hasMoney, ranked, others } = crewWrapView(wrap, awardRows);');
    expect(wrap.match(/\{canShare \? \(/g)).toHaveLength(2);
    expect(wrap.match(/showMoney=\{posterMoney\}/g)).toHaveLength(2);
    expect(wrap).toContain('posterMoney = showMoney && hasMoney;');
    expect(wrap).toContain('{ranked.map((m) => (');
    expect(read('../shared/src/utils/sharePoster.ts')).toContain('folds: rows.length > 0 ? [{ rows }] : [],');
    expect(crewPoster).not.toContain('CREW_POSTER_NO_SEEN');
  });

  it('crew poster says loved, not pick, and the card poster keeps both the rating glyph and the Must star', () => {
    const words = read('../shared/src/utils/crewWrapPoster.ts');
    expect(words).toContain('you both loved');
    expect(words).toContain("'sets loved together'");
    for (const src of [crewPoster, words]) expect(src).not.toMatch(/shared pick(?!s\.)|favorite/i);
    expect(cardPoster).toContain("<Ionicons name={RATING_IONICON[r.rating] ?? 'trophy'}");
    expect(read('components/ScheduleImagePoster.tsx')).toContain('{model.icons.map((i) => (');
    const folds = [{ rows: [{ name: 'Nala', must: true }, { name: 'Wooli', rating: 4 }] }];
    const model = wrapCardPoster({ card: { kind: 'plan', kicker: '', headline: 'Nala', folds }, festivalName: 'Coachella' });
    expect([model.icons.length, model.ratings.map((r) => r.rating)]).toEqual([1, [4]]);
    expect(cardPoster).not.toContain('borderWidth');
  });
});
