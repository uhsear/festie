// Source-level guards for the top of the mobile set sheet (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const sheet = read('app/set/[setId].tsx');
const flat = sheet.replace(/\s+/g, ' ');
const styles = read('components/set-detail/styles.ts');
const scroll = sheet.indexOf('<Animated.ScrollView');

describe('set sheet top', () => {
  it('keeps the stage pill and the time in the fixed header, once each', () => {
    for (const mark of ['styles.stagePill', '<LiveBadge', '<Animated.Text style={[styles.time, dateLineStyle]}', '{move.line}']) {
      expect(sheet.indexOf(mark)).toBeGreaterThan(-1);
      expect(sheet.indexOf(mark)).toBeLessThan(scroll);
      expect(sheet.split(mark)).toHaveLength(2);
    }
  });

  // The time was larger than the capped artist name and broke as "1:00 / PM – 3:00 PM".
  it('caps the header text, and wraps the line only between the date and the time', () => {
    const header = sheet.slice(sheet.indexOf('styles.headerBar,'), scroll);
    expect(header.match(/<(?:Animated\.)?Text\b/g)).toHaveLength(5);
    expect(header.match(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/g)).toHaveLength(5);
    expect(sheet).toContain("timeRange.replaceAll(' ', '\\u00A0')");
    expect(header).toContain('{whenLine.replace(timeRange, unbrokenRange)}');
  });

  it('names the artist beside the time once the title is scrolled away, without changing the header height', () => {
    // The swap follows the finger on the UI thread, ends where the artist row ends, and waits for its height.
    expect(sheet).toContain('onScroll={onScroll}');
    expect(flat).toContain('artistRowHeight.value === 0 ? 0 : Math.min(1, Math.max(0, (scrollY.value - artistRowHeight.value) / HEADER_FADE_PT + 1))');
    expect(sheet).toContain('scheduleOnRN(setNameScrolledOff, off)');
    // The date line stays laid out and the artist line lies over it, both always mounted.
    expect(sheet).toContain('useAnimatedStyle(() => ({ opacity: 1 - nameInHeader.value }))');
    expect(flat).toContain('</Animated.Text> <Animated.View style={[styles.scrolledLine, artistLineStyle]}>');
    expect(sheet).toContain('translateY: reduceMotion ? 0 :');
    expect(styles).toMatch(/scrolledLine: \{\s*position: 'absolute',/);
    // Only the name may shorten, and a screen reader still gets the date.
    expect(flat).toContain('<Text style={[styles.time, styles.scrolledArtist]} numberOfLines={1}');
    expect(sheet).toContain('nameScrolledOff ? `${artistName}, ${spokenWhen}` : spokenWhen');
    expect(sheet).toContain('const spokenWhen = whenLine.replace(timeRange, (set && spokenSetTimeRange(set)) || timeRange);');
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
