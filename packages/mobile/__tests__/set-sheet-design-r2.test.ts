import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('set sheet design sweep round 2', () => {
  const src = read('app/set/[setId].tsx');

  it('offers a retry for a non-404 resolve failure and keeps "not found" for 404', () => {
    expect(src).toContain('setResolveFailure(classifySetLinkError(err))');
    expect(src).toContain("setResolveFailure('gone')");
    expect(src).toContain("if (resolveFailure !== 'gone')");
    expect(src).toContain('message={SET_SHEET_COPY.setLink.gone.message}');
    expect(src).not.toContain("This set isn't loaded");
  });

  it('names the pref-off action like the tab and web', () => {
    expect(src).toContain("'Turn on in More'");
    expect(src).not.toContain('Open Account');
    expect(src).toContain("'Open Settings'");
  });

  it('shows the join line to a signed-in user without a profile', () => {
    expect(src).toContain('{user && currentProfile ? (');
    expect(src).toContain('GUEST_PROMPT_COPY.joinForNotes');
  });

  it('puts the clash card and rating next to the pick row, rating first once ended', () => {
    expect(src.indexOf('{ended ? ratingBlock : null}')).toBeLessThan(src.indexOf('Priority picker'));
    expect(src.indexOf('<ClashPrompt')).toBeGreaterThan(src.indexOf('Priority picker'));
    // The time leads the actions (R4-28), so the clash card never names a time before the sheet does.
    const time = src.indexOf('<Text style={[styles.time, nameScrolledOff && styles.timeCovered]}');
    expect(time).toBeGreaterThan(-1);
    expect(time).toBeLessThan(src.indexOf('Priority picker'));
  });

  it('renders the live badge beside the stage pill', () => {
    expect(src).toContain("import LiveBadge from '../../components/LiveBadge'");
    expect(src).toContain('<LiveBadge');
  });

  it('marks section labels as headings and labels the player', () => {
    const flat = src.replace(/\s+/g, ' ');
    for (const label of ['Your pick', 'Your note', 'Rate this set', '{SET_SHEET_COPY.crewNotes}', 'Crew note (your crew sees this)']) {
      expect(flat).toContain(`accessibilityRole="header"> ${label} </Text>`);
    }
    expect(src).toContain('Spotify player for');
    expect(src).toContain("'Loading player'");
  });
});
