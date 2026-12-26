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

  it('a rated set is one full-size button that speaks its rating and stage', () => {
    const list = wrap.slice(wrap.indexOf('allSorted.slice(0, RATED_PREVIEW_ROWS)'), wrap.indexOf('allSorted.length > RATED_PREVIEW_ROWS'));
    expect(list).toMatch(/<ArtistNameRow\s[^]*<RatingTag rating=\{s\.rating\} compact \/>[^]*name="chevron-forward"[^]*<\/ArtistNameRow>/);
    expect(list).toContain("detail={[RATING_LABEL[s.rating] ?? `${s.rating}/5`, s.stageName].filter(Boolean).join(', ')}");
    // The crew's loved sets use the same row.
    expect(wrap.match(/<ArtistNameRow\b/g)).toHaveLength(2);
    expect(wrap.match(/style=\{\[styles\.allRow, i === shown\.length - 1 && styles\.allRowLast\]\}/g)).toHaveLength(2);
    expect(wrap).toMatch(/ {2}allRow: \{[^}]*minHeight: 44,/);
    expect(wrap).not.toContain('ArtistNameButton');
  });

  it('leaves the left edge of the card pager to the iOS back swipe, over the cards only', () => {
    const block = wrap.slice(wrap.indexOf('<View style={styles.posterBlock}>'), wrap.indexOf('styles.dots, styles.posterInset'));
    // A later sibling of the pager, so a touch there never reaches it.
    expect(block).toMatch(/<\/View>\s*\)\}\s*\/>[^]*\{Platform\.OS === 'ios' \? \(\s*<View\s+style=\{styles\.backSwipeEdge\}\s+collapsable=\{false\}\s+accessibilityElementsHidden/);
    expect(wrap).toContain("backSwipeEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 20 }");
    // The strip relies on the full-screen back gesture that iOS 26 turns on by default.
    expect(wrap).not.toContain('fullScreenGestureEnabled');
  });

  it('crew superlatives wrap instead of truncating', () => {
    expect(wrap).not.toMatch(/styles\.superValue\} numberOfLines/);
    expect(wrap).toContain('overlapText(wrap.topOverlap)');
  });

  it('rate: progress is named for position, focus moves to the artist, skip and festival name match web', () => {
    expect(rate).toContain('<ProgressLine value={index + 1} max={data.sets.length} label="Rating progress" />');
    expect(rate).not.toContain('"Sets rated"');
    expect(rate).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(rate).toContain('<Button label="Skip"');
    expect(rate).not.toContain('label="Next"');
    expect(rate).toContain('Nothing to rate at ${data.festival.name} yet');
  });
});
