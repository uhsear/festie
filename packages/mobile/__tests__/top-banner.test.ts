import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('top banner tap targets (FU-P56)', () => {
  it('always grows the compact SOS strip and the failed-sync bar to 44 pt under the inset; no hitSlop', () => {
    const sos = read('components/SosBanner.tsx');
    expect(sos).toContain('minHeight: topInset + MIN_TAP_TARGET');
    expect(sos).not.toContain('headerPadsBelow');
    expect(sos).toContain('const MIN_TAP_TARGET = 44');
    expect(sos).not.toContain('hitSlop');
    const offline = read('components/OfflineBanner.tsx');
    expect(offline).toContain('{ paddingTop: insets.top, minHeight: insets.top + 44 }');
    expect(offline).not.toContain('headerPadsBelow');
    expect(offline).not.toContain('hitSlop');
  });
});

describe('native stack headers', () => {
  it('ScreenHeader takes the inset once and no longer pads by the banner height', () => {
    const header = read('components/ScreenHeader.tsx');
    expect(header).toContain('const topInset = useHeaderTopInset();');
    expect(header).toContain('paddingTop: topInset + t.spacing[2]');
    expect(header.match(/topInset \+/g)).toHaveLength(1);
    expect(header).not.toContain('useSafeAreaInsets');
    expect(header).not.toContain('useTopBannerHeight');
    expect(header).not.toContain('useAddPaddedHeader');
  });

  it('ScreenHeader draws the subtitle inside the title button, and the button says it', () => {
    const header = read('components/ScreenHeader.tsx');
    const button = header.slice(header.indexOf('onPress={onTitlePress}'), header.indexOf('</AppPressable>\n        ) : ('));
    expect(button).toMatch(/\{wraps \? null : <TitleChevron \/>\}\s*<\/View>\s*\{subtitleText\}/);
    expect(button).toContain("accessibilityLabel={[titleAccessibilityLabel ?? title, subtitle].filter(Boolean).join('. ')}");
    // A long name is cut before it pushes the chevron under the bell.
    expect(header).toMatch(/titleButtonText: \{\s*flexShrink: 1,/);
    // The no-break space keeps a short name from being cut where the title box is measured too narrow.
    expect(header).toContain("text={onTitlePress && !wraps ? title + '\\u00A0' : title}");
    // The row inside gives the button its 44pt target.
    expect(header).toMatch(/titleRow: \{[^}]*minHeight: 44,/);
  });

  it('ScreenHeader keeps the title, the bell and the back chevron on one 44pt line on every screen', () => {
    const header = read('components/ScreenHeader.tsx');
    expect(header).toMatch(/\n {2}row: \{[^}]*alignItems: 'flex-start'/);
    expect(header).toMatch(/<View style=\{styles\.titleLine\}>\{titleText\}<\/View>\s*\{subtitleText\}/);
    expect(header).toMatch(/titleLine: \{\s*justifyContent: 'center',\s*minHeight: 44,\s*\}/);
    expect(header).toMatch(/\n {2}back: \{[^}]*height: 44,/);
  });

  it('ScreenHeader draws the chevron after the last word of a title that may wrap', () => {
    const header = read('components/ScreenHeader.tsx');
    const title = header.slice(header.indexOf('const titleText = ('), header.indexOf('const subtitleText'));
    expect(header).toContain('const wraps = titleLines > 1;');
    // A fixed page title such as "Choose a festival" wraps at large text and is never cut.
    expect(title).toContain('numberOfLines={onTitlePress ? titleLines : 2}');
    expect(title).toMatch(/<DisplayWords [^>]*\/>[\s\S]*\{onTitlePress && wraps \? <>\{'\\u00A0'\}<TitleChevron \/><\/> : null\}\s*<\/Text>/);
  });
});

describe('root banner stack (R5-279)', () => {
  it('the root banner stack scrolls instead of clipping its bars', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('<ScrollView');
    expect(layout).not.toMatch(/maxHeight: '40%',\s*overflow: 'hidden'/);
  });
});

describe('Timeline segment while no set has a time (FU-P56)', () => {
  it('draws one search button in place of the segments, since there is no view to choose', () => {
    const switcher = read('components/schedule/ScheduleViewSwitcher.tsx');
    expect(switcher).toMatch(/\{timesNotOut \? null : \(\s*<View style=\{\[styles\.switcherFlex, dayChips && styles\.switcherWithDays\]\}>\s*<SegmentedControl/);
    expect(switcher.match(/<SegmentedControl/g)).toHaveLength(1);
    expect(switcher.match(/accessibilityLabel=\{COPY\.schedule\.searchShow\}\s*>/g)).toHaveLength(1);
    expect(read('app/(tabs)/index.tsx')).toContain('timesNotOut={!festivalHasTimedSets}');
  });

  it('a disabled segment is inert', () => {
    const segmented = read('components/SegmentedControl.tsx');
    expect(segmented).toContain('disabled={option.disabled}');
    expect(segmented).toContain('disabled: !!option.disabled');
  });
});
