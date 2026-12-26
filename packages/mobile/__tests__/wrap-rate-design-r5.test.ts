import { describe, it, expect } from 'vitest';
import { wrapCardPoster } from '@festie/shared/utils/sharePoster';
import { read } from './read-source';

describe('wrap and rate design sweep round 5 source guards', () => {
  const wrap = read('app/wrap.tsx');
  const rate = read('app/rate.tsx');
  const crewPoster = read('components/CrewWrapPoster.tsx');
  const cardPoster = read('components/wrap/WrapCardPoster.tsx');

  it('rate remembers seen and missed per set, scrolls to the top and opens the five steps on Saw it', () => {
    expect(rate).toContain('Record<string, boolean>');
    expect(rate).not.toContain('seenId');
    expect(rate).toContain('scrollTo({ y: 0, animated: false })');
    // Saw it saves the mark at once and asks how it was, for the same set.
    expect(rate).toMatch(/on=\{seen\[set\.setId\] === true\}[^]*?mark\(set\.setId, true\);[^]*?setSteps\(\(all\) => \[\.\.\.all, \{ at: index, five: true \}\]\);/);
    expect(rate).toMatch(/\{five \? \(\s*<View [^>]*onTouchStart=\{cancelPendingAdvance\} onStartShouldSetResponderCapture=\{rowsJustMoved\}>\s*<RatingButtons/);
    expect(rate).toMatch(/<RatingButtons\s[^>]*initial=/);
    expect(rate).toContain("announceForAccessibility('Saved, next set')");
    expect(rate).toContain('{`${index + 1} of ${data.sets.length}`}');
  });

  it('rate: Skip only goes on, it saves nothing', () => {
    expect(rate).toContain('<Button label="Skip" variant="quiet" onPress={advance} />');
    const advance = rate.slice(rate.indexOf('const advance ='), rate.indexOf('const cancelPendingAdvance'));
    expect(advance).not.toMatch(/mark|setSeen|setRatedIds|rateSet/);
  });

  it('rate: a rating that is saved after Skip or Back is counted and moves nothing', () => {
    const onRated = rate.slice(rate.indexOf('onRated={(rating) => {'), rate.indexOf('next();'));
    const [before, after] = onRated.split('if (shown.current !== steps) return;');
    expect(before).toContain('setRatedIds(');
    expect(before).not.toMatch(/mark\(|announce/);
    expect(after).toContain('mark(set.setId, true);');
    // The ref follows the steps on the screen.
    expect(rate).toMatch(/if \(shown\.current === steps\) return;\s*shown\.current = steps;/);
  });

  it('rate drops a cleared rating from the rated count so All rated stays true to the saved ratings', () => {
    expect(rate).toContain('onCleared={() => setRatedIds(');
    expect(read('components/RatingButtons.tsx')).toContain('onCleared?.()');
  });

  it('rate puts the full list left of Skip in the line above the progress line', () => {
    expect(rate.indexOf('label={RATE_PAGE_COPY.fullList}')).toBeLessThan(rate.indexOf('label="Skip"'));
    expect(rate.indexOf('label="Skip"')).toBeLessThan(rate.indexOf('<ProgressLine'));
    expect(rate).toContain('styles.topLine');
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
    expect(cardPoster).toContain("<Sign name={RATING_SIGN[r.rating] ?? 'trophy'}");
    expect(read('components/ScheduleImagePoster.tsx')).toContain('{model.icons.map((i) => (');
    const folds = [{ rows: [{ name: 'Nala', must: true }, { name: 'Wooli', rating: 4 }] }];
    const model = wrapCardPoster({ card: { kind: 'plan', kicker: '', headline: 'Nala', folds }, festivalName: 'Coachella' });
    expect([model.icons.length, model.ratings.map((r) => r.rating)]).toEqual([1, [4]]);
    expect(cardPoster).not.toContain('borderWidth');
  });
});
