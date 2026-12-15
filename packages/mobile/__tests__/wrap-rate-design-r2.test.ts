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

  it('personal hero comes from the shared util and the handle row needs a username', () => {
    expect(wrap).toContain('personalWrapHero(data)');
    expect(wrap).toContain('{username ? (');
    expect(wrap).not.toContain("username ?? 'you'");
  });

  it('tabs are 44pt, sit in a tablist and use the shared labels', () => {
    expect(wrap).toContain('accessibilityRole="tablist"');
    expect(wrap).toMatch(/  tab: \{[^}]*minHeight: 44,/);
    expect(wrap).toContain('WRAP_TAB_LABELS.me');
    expect(wrap).toContain('WRAP_TAB_LABELS.crew');
  });

  it('poster preview is capped and wrap data is keyed by festival and crew', () => {
    expect(wrap).toContain('Math.min(width, MAX_PREVIEW_W)');
    expect(wrap).toContain('loaded?.key === wrapKey');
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
    expect(wrap).toContain('sharedSets.slice(0, 3)');
  });

  it('rate: progress is named for position, focus moves to the artist, skip and festival name match web', () => {
    expect(rate).toContain('accessibilityLabel="Progress through sets"');
    expect(rate).not.toContain('"Sets rated"');
    expect(rate).toContain('AccessibilityInfo.setAccessibilityFocus(node)');
    expect(rate).toContain('<Button label="Skip"');
    expect(rate).not.toContain('label="Next"');
    expect(rate).toContain('No ended picks at ${data.festival.name} yet');
  });
});
