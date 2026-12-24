// Source-level guards for T10 packet B (large text on the schedule screens).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { read } from './read-source';


describe('T10 schedule large-text guards', () => {
  it('TimelineView caps the hint and widens the gutter at large text', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toMatch(/<Text style=\{styles\.hintText\} maxFontSizeMultiplier=/);
    expect(src).toContain('GUTTER_W_LARGE');
    expect(src).toContain('useLargeText()');
  });

  it('SegmentedControl caps the label scale instead of shrinking it', () => {
    const src = read('components/SegmentedControl.tsx');
    expect(src).toContain('SEGMENT_FONT_SCALE = 1.2');
    expect(src).toContain('maxFontSizeMultiplier={width < NARROW_W ? SEGMENT_FONT_SCALE_NARROW : SEGMENT_FONT_SCALE}');
    expect(src).not.toContain('adjustsFontSizeToFit');
  });

  it('no text shrinks to fit but the fixed expense filter labels: React Native ignores minimumFontScale, so a name has no floor', () => {
    const shrinking = ['app', 'components'].flatMap((dir) =>
      readdirSync(join(__dirname, '..', dir), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.tsx'))
        .map((file) => `${dir}/${file.replaceAll('\\', '/')}`)
        .filter((file) => read(file).includes('adjustsFontSizeToFit')),
    );
    expect(shrinking).toEqual(['components/CrewExpenses.tsx']);
  });

  it('the fixed page titles stay whole in large text: the native header caps the scale, Privacy policy included', () => {
    const texts = read('components/HeaderTitle.tsx').match(/<Text\s[^>]*>/g)!;
    expect(texts).toHaveLength(2);
    for (const text of texts) expect(text).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
    expect(read('app/_layout.tsx')).toMatch(/name="privacy"\s+options=\{\{[^}]*headerShown: true, title: ACCOUNT_COPY\.privacyTitle \}\}/);
  });

  it('SegmentedControl sizes slots to content and keeps the 44 target, so Timeline is not cut', () => {
    const src = read('components/SegmentedControl.tsx');
    const slot = src.match(/segmentSlot: \{([^}]*)\}/)![1]!;
    expect(slot).toContain('flexGrow: 1');
    expect(slot).toContain("flexBasis: 'auto'");
    expect(slot).not.toMatch(/flex: 1/);
    const segment = src.match(/\n {2}segment: \{([^}]*)\}/)![1]!;
    expect(segment).toContain('minWidth: 44');
    expect(segment).toContain('minHeight: 44');
    expect(src).toContain("typeStyle('label')");
    expect(src).not.toMatch(/letterSpacing|fontWeight/);
  });

  it('the stage strip drops its heading before the stage name wraps or gets less than its share', () => {
    const src = read('components/TimelineView.tsx');
    // The longest name's measured one-line width decides; until every width is known the heading stays out.
    expect(src).toContain('onTextLayout={onTextLayout}');
    expect(src).toMatch(/e\.nativeEvent\.lines\.reduce\(\(w, line\) => w \+ line\.width, 0\)/);
    expect(src).toMatch(/const roomBesideHeading =[^;]*DOTS_HEADING_W \* fontScale;/);
    expect(src).toMatch(
      /const headingFits = roomBesideHeading >= Math\.max\(STAGE_NAME_W, STAGE_DOT_W \+ t\.spacing\[2\] \+ longestName\);/,
    );
    expect(src).toMatch(/\{headingFits \? \(\s*<Text style=\{styles\.dotsHeading\}/);
    expect(src).toMatch(/ {2}stripStage: \{[^}]*minWidth: STAGE_NAME_W/);
  });

  it('the stage strip measures every stage name at once, so a swipe does not blink the heading', () => {
    const src = read('components/TimelineView.tsx');
    const strip = src.slice(src.indexOf('export function TimelineStageStrip('), src.indexOf('export function TimelineNowButton('));
    const unseen = strip.slice(strip.indexOf('style={styles.nameMeasure}'), strip.indexOf('{headingFits ? ('));
    expect(unseen).toMatch(/visibleStages\.map\(\(st\) => \(\s*<StageName/);
    expect(unseen).toContain('onTextLayout=');
    // The copies stay out of the screen reader tree and out of the way of a touch.
    expect(unseen).toContain('accessibilityElementsHidden');
    expect(unseen).toContain('importantForAccessibility="no-hide-descendants"');
    expect(unseen).toContain('pointerEvents="none"');
    expect(strip).toContain('Math.max(...visibleStages.map((st) => nameWidths.find((n) => n.name === st.name)?.w ?? Infinity))');
  });

  it('the pick pills keep one line each, and the confirm-email buttons drop under a squeezed message', () => {
    const sheet = read('app/set/[setId].tsx');
    expect(sheet).toMatch(/maxFontSizeMultiplier=\{PICK_FONT_SCALE\}\s+numberOfLines=\{1\}/);
    const banner = read('components/VerifyEmailBanner.tsx');
    expect(banner).toMatch(/ {2}banner: \{[^}]*flexWrap: 'wrap'/);
    expect(banner).toMatch(/ {2}message: \{[^}]*minWidth: 200/);
  });

  it('notification rows drop the icon and put the switch under the text at large text', () => {
    const row = read('components/ToggleRow.tsx');
    expect(row).toContain('useLargeText()');
    expect(row).toMatch(/style=\{\[styles\.row, style, large && styles\.rowStacked\]\}/);
    expect(row).toMatch(/ {2}rowStacked: \{[^}]*flexDirection: 'column'/);
    const push = read('components/AccountNotificationsSection.tsx');
    expect(push).toMatch(/style=\{\[styles\.row, large && styles\.rowStacked\]\}\s+disabled=/);
    expect(push).toMatch(/style=\{\[styles\.row, large && styles\.rowStacked\]\} accessible accessibilityLabel=\{`SOS/);
    // Every row draws its icon through RowIcon, which holds the one guard.
    expect(push).toMatch(/function RowIcon\([\s\S]*?const large = useLargeText\(\);\s+if \(large\) return null;/);
    const prefs = read('components/AccountNotificationPrefsSection.tsx');
    expect(prefs.match(/<RowIcon\b/g)).toHaveLength(5);
    expect(prefs).not.toContain('styles.rowIcon');
  });

  it('PhaseHomeActions caps both shortcut chip labels', () => {
    const src = read('components/PhaseHomeActions.tsx');
    expect(src.match(/<Text style=\{styles\.chipText\} numberOfLines=\{1\} maxFontSizeMultiplier=\{MAX_FONT_SCALE\}>/g)).toHaveLength(2);
  });

  it('FestivalList caps the name and allows two location lines', () => {
    const src = read('components/FestivalList.tsx');
    expect(src).toContain("typeScaleCap('title')");
    expect(src).toMatch(/styles\.metaText\} numberOfLines=\{2\}/);
  });

  it('set sheet shrinks the photo, hides it at large text, and caps the name', () => {
    const src = read('app/set/[setId].tsx');
    expect(read('components/set-detail/styles.ts')).toContain('height: 64');
    expect(src).toContain("typeScaleCap('display-lg')");
    expect(src).toMatch(/artistPhoto && !largeText/);
  });

  it('SetCardMobile caps the artist title', () => {
    expect(read('components/SetCardMobile.tsx')).toContain("typeScaleCap('title')");
  });

  it('SetCardMobile caps the time, a label, at the shared scale', () => {
    const line = read('components/SetCardMobile.tsx').split('\n').find((l) => l.includes('styles.time,'))!;
    expect(line).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
  });
});
