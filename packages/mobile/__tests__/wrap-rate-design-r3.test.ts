import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('wrap and rate design sweep round 3 source guards', () => {
  const wrap = read('app/wrap.tsx');
  const rate = read('app/rate.tsx');

  it('the no-crew empty state points to the crew screen', () => {
    expect(wrap).toContain("label: 'Go to Crew'");
  });

  it('crew picks wrap fully and sets seen together has a Show all control', () => {
    expect(wrap).not.toMatch(/styles\.memberPicks\} numberOfLines/);
    expect(wrap).toContain('wrap.setsSeenTogether.slice(0, RATED_PREVIEW_ROWS)');
  });

  it('copy avoids "favourite" and uses the shared top-rated count', () => {
    expect(wrap).not.toMatch(/favourite/i);
    expect(wrap).toContain('lovedByLabel(set.count)');
  });

  it('share buttons report busy and main titles are headings', () => {
    expect(wrap.match(/accessibilityState=\{\{ busy: sharing, disabled: sharing \}\}/g)).toHaveLength(2);
    expect(wrap).toMatch(/styles\.pendingTitle\} accessibilityRole="header"/);
    expect(wrap).toMatch(/styles\.festivalName\} accessibilityRole="header"/);
    expect(wrap).not.toContain('accessibilityRole="list"');
  });

  it('rate resets per festival, shows sign-in for guests and clears the bottom inset', () => {
    expect(rate).toContain('<RateFlow key={festivalId ?? \'none\'}');
    expect(rate).toContain("signInTo('rate your sets')");
    expect(rate).toContain('paddingBottom: insets.bottom + t.spacing[4]');
    expect(rate).toContain('message={errorMessage}');
  });
});
