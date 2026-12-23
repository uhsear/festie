import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('wrap and rate design sweep round 2 source guards', () => {
  const wrap = read('app/wrap.tsx');
  const rate = read('app/rate.tsx');

  it('crew wrap shows the skeleton, not the error state, before its first fetch starts', () => {
    expect(wrap).toContain('if (!wrap && error === null)');
  });

  it('crew wrap leaves out results it does not have and tells an empty crew what to do', () => {
    expect(wrap).not.toContain('Rate more sets together');
    expect(wrap).not.toContain('No expenses yet');
    expect(wrap).toContain('Invite a crewmate to see your Crew Wrap');
    expect(wrap).toContain('${COPY.wrap.crewName} is still empty');
  });

  it('the personal view has no hero that repeats the cards, and the handle row needs a username', () => {
    expect(wrap).not.toContain('personalWrapHero');
    expect(wrap).toContain('{username ? (');
    expect(wrap).not.toContain("username ?? 'you'");
  });

  it('tabs are 44pt, sit in a tablist and use the shared labels', () => {
    const control = read('components/SegmentedControl.tsx');
    expect(wrap).toMatch(/<SegmentedControl\s+options=\{\[[\s\S]*?value=\{shownTab\}\s+onChange=\{selectTab\}/);
    expect(control).toContain('accessibilityRole="tablist"');
    expect(control).toMatch(/  segment: \{[^}]*minHeight: 44,/);
    expect(wrap).toContain('WRAP_TAB_LABELS.me');
    expect(wrap).toContain('WRAP_TAB_LABELS.crew');
  });

  it('poster preview is capped and wrap data is keyed by festival and crew', () => {
    expect(wrap).toContain('Math.min(width, MAX_PREVIEW_W)');
    expect(wrap).toContain('loaded?.key === wrapKey');
  });

  it('the card pager leaves the next card in view and one step drives snap, layout and swipe end', () => {
    expect(wrap).toContain('Math.min((cardH * POSTER_W) / POSTER_H, view.width - 64, MAX_PREVIEW_W)');
    expect(wrap).not.toContain('pagingEnabled');
    expect(wrap).toContain('snapToInterval={cardStep}');
    expect(wrap).toContain('{ length: cardStep, offset: cardStep * i, index: i }');
    expect(wrap).toContain('Math.round(e.nativeEvent.contentOffset.x / cardStep)');
  });

  it('share failure says so before the text fallback and skips it on dismissal', () => {
    expect(wrap).toContain("Couldn't create the image. Sharing text instead.");
    expect(wrap).toContain('/cancel|dismiss/i');
    expect(wrap.match(/await fallBackToText\(e, shareText\)/g)).toHaveLength(2);
  });

  it('the rated list is capped with a Show all control', () => {
    expect(wrap).toContain('allSorted.slice(0, RATED_PREVIEW_ROWS)');
  });

  it('crew superlatives wrap instead of truncating', () => {
    expect(wrap).not.toMatch(/styles\.superValue\} numberOfLines/);
    expect(wrap).toContain('overlapText(wrap.topOverlap)');
  });

  it('rate: progress is named for position, focus moves to the artist, skip and festival name match web', () => {
    expect(rate).toContain('accessibilityLabel="Rating progress"');
    expect(rate).not.toContain('"Sets rated"');
    expect(rate).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(rate).toContain('<Button label="Skip"');
    expect(rate).not.toContain('label="Next"');
    expect(rate).toContain('Nothing to rate at ${data.festival.name} yet');
  });
});
