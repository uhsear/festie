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
    expect(header).toContain('paddingTop: topInset + t.spacing[4]');
    expect(header).not.toContain('useSafeAreaInsets');
    expect(header).not.toContain('useTopBannerHeight');
    expect(header).not.toContain('useAddPaddedHeader');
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
    expect(switcher).toMatch(/\{timesNotOut \? null : \(\s*<View style=\{styles\.switcherFlex\}>\s*<SegmentedControl/);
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
