// Source-level guards for the top of the mobile set sheet (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const sheet = read('app/set/[setId].tsx');
const flat = sheet.replace(/\s+/g, ' ');
const styles = read('components/set-detail/styles.ts');
const scroll = sheet.indexOf('<ScrollView');

describe('set sheet top', () => {
  it('keeps the stage pill and the time in the fixed header, once each', () => {
    for (const mark of ['styles.stagePill', '<LiveBadge', '<Text style={styles.time}>', '{move.line}']) {
      expect(sheet.indexOf(mark)).toBeGreaterThan(-1);
      expect(sheet.indexOf(mark)).toBeLessThan(scroll);
      expect(sheet.split(mark)).toHaveLength(2);
    }
  });

  it('puts the Spotify logo directly after the artist row', () => {
    expect(flat).toContain('</View> </View> {spotifyAttribution ? <SpotifyAttribution');
    expect(sheet.indexOf('<SpotifyAttribution')).toBeGreaterThan(sheet.indexOf('style={styles.artistRow}'));
    expect(sheet).toContain('spotifyAttribution?.href !== spotifyArtist?.url');
  });

  it('gates the locked controls on readOnly, so an ended set in a running festival still takes notes', () => {
    expect(sheet).toContain('readOnly && ((canPick && myPick) || personal.value)');
    expect(flat).toContain('readOnly ? ( personal.value ? <View style={styles.section}>{privateNote}</View> : null');
    expect(flat).toContain(') : readOnly ? null : user ? (');
    expect(sheet).not.toMatch(/\bended\s*(&&|\|\||\?\s*\()/);
  });

  it('names a reminder to a screen reader only while one can be set', () => {
    expect(sheet).toContain('accessibilityLabel={canRemind ? `Reminder and note: ${reminderSummary}` : reminderSummary}');
  });

  it('spaces sections apart with one gap', () => {
    expect(styles).toMatch(/content: \{[^}]*gap: t\.spacing\[6\]/);
    expect(styles.match(/\n {2}section: \{([^}]*)\}/)![1]).not.toContain('margin');
  });
});
