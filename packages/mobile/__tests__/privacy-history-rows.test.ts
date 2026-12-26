// Source-level guards: mobile tests run without an RN renderer.
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('festival history says each fact once', () => {
  const src = read('components/AccountHistorySection.tsx');

  it('a top artist shows the icon of its own rating, so a 1 cannot show the flame', () => {
    expect(src).toContain('RATING_IONICON[a.bestRating]');
    expect(src).toContain('RATING_LABEL[a.bestRating]');
    expect(src).not.toMatch(/['"]flame(-outline)?['"]/);
  });

  it('a top artist leads with its rating and has no rank, on screen or spoken', () => {
    const row = src.slice(src.indexOf('{topArtists.map('), src.indexOf('{seenMostCard}\n    </Wrapper>'));
    expect(row).toContain("detail={facts.join(', ')}");
    expect(row.indexOf('RATING_IONICON[a.bestRating]')).toBeLessThan(row.indexOf('styles.artistName}'));
    expect(row).not.toMatch(/i \+ 1|number \$\{/);
    expect(src).not.toMatch(/medal|styles\.rank/);
  });

  it('a festival name wraps, so large text does not cut its year', () => {
    expect(src).toMatch(/<Text style=\{styles\.festName\}>\s*\{f\.festivalName/);
  });

  it('the timeline facts are one line, not chips', () => {
    expect(src).not.toContain('MetaChip');
  });

  it('the timeline row reads its facts to a screen reader, which the tiles no longer do for one festival', () => {
    expect(src).toContain('const facts = historyFacts(f);');
    expect(src).toContain("wrap. ${facts.join(', ')}`}");
  });

  it('the stat tiles need more than one festival', () => {
    expect(src).toContain('byFestival.length > 1 ? (');
  });

  it('makes each artist row one full-size button, in both lists', () => {
    expect(src.match(/<ArtistNameRow\b/g)).toHaveLength(2);
    expect(src).not.toContain('ArtistNameButton');
    expect(/\n {2}artistRow: \{([^}]*)\}/.exec(src)?.[1]).toContain('minHeight: t.minTarget');
    const row = read('components/ArtistName.tsx').split('export function ArtistNameRow')[1]?.split('\n}\n')[0];
    expect(row).toContain('accessibilityRole="button"');
    expect(row).toContain('accessibilityLabel={`Open ${target.title}. ${detail}`}');
  });

  it('counts ratings without calling them sets seen', () => {
    expect(src).toContain('rated ${a.timesRated} times');
    expect(src).not.toMatch(/seen \$\{|timesRated\}?×/);
  });
});

describe('a short privacy row keeps the full sentence for screen readers', () => {
  it('labels every row with its whole value', () => {
    expect(read('components/AccountPrivacySection.tsx')).toContain('accessibilityLabel={`${row.label}: ${row.value}`}');
  });

  it('keeps blocked people in a card of their own, after Stop all sharing', () => {
    const src = read('components/AccountPrivacySection.tsx');
    const cards = src.split('<View style={styles.card}>');
    expect(cards).toHaveLength(3);
    expect(cards[1]).toContain('PRIVACY_COPY.stopButton');
    expect(cards[1]).not.toContain('blockedUsers.map(');
    expect(cards[2]).toContain('blockedUsers.map(');
    // The heading stands right above the second card, after everything in the first one.
    expect(cards[1]).toMatch(/PRIVACY_COPY\.stopButton[^]*<SectionLabel>\{MODERATION_COPY\.blockedListTitle\}<\/SectionLabel>\s*$/);
  });

  it('gives the artist name no flex, which stretched its row over several screens', () => {
    const history = read('components/AccountHistorySection.tsx');
    const style = /\n {2}artistName: \{([^}]*)\}/.exec(history)?.[1];
    expect(style).toContain('t.colors.text.primary');
    expect(style).not.toMatch(/\bflex/);
  });
});
