import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('personal wrap tab and empty-state source guards', () => {
  const wrap = read('app/wrap.tsx');

  it('decides the opening tab per wrap, keeps it across refetches and lets a tap win', () => {
    expect(wrap).toContain('decideOpenOnCrew(p?.key === wrapKey ? p.openOnCrew : null, res)');
    expect(wrap).toContain("const shownTab = !tabChosen && loaded?.key === wrapKey && loaded.openOnCrew ? 'crew' : tab;");
    expect(wrap).toMatch(/setTab\(next\);\s+setTabChosen\(true\);/);
  });

  it('an archived empty wrap offers the Crew Wrap only when there is one', () => {
    expect(wrap).toContain('title={COPY.wrap.emptyEnded.title}');
    expect(wrap).toContain(
      "action={hasCrewWrap(data) ? { label: COPY.wrap.emptyEnded.cta, onPress: () => selectTab('crew') } : undefined}",
    );
  });

  it('offers a write only when the festival is known to be live', () => {
    expect(wrap).toMatch(/archived === false\s+\? \{ label: COPY\.wrap\.empty\.cta,/);
    expect(wrap).toContain('const rateNext = archived === false && toRate > 0;');
    expect(wrap.match(/archived === false/g)).toHaveLength(5);
  });

  it('the row under the cards goes to Rate while sets are left, else to the caught list', () => {
    expect(wrap).toMatch(/rateNext\s+\? \{ pathname: '\/rate',[^\n]*\s+: \{ pathname: '\/caught',/);
    expect(wrap).toContain("{rateNext ? 'Rate your night' : 'Sets you caught'}");
  });
});
