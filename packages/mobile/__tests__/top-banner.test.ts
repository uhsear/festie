import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { read } from './read-source';
import { headerTopPadding, isNativeHeaderRoute } from '../contexts/TopBannerContext';

describe('headerTopPadding (FU-P56)', () => {
  it('owns the status-bar inset when no overlay shows', () => {
    expect(headerTopPadding(24, 16, 0, 8)).toBe(40);
  });

  it('starts below a one-line strip that already ends inside its own padding', () => {
    expect(headerTopPadding(24, 16, 24 + 16, 8)).toBe(48);
  });

  it('starts below two strips instead of sitting under the second', () => {
    expect(headerTopPadding(24, 16, 24 + 44 + 44, 8)).toBe(120);
  });
});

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
    expect(header).toContain('paddingTop: insets.top + t.spacing[4]');
    expect(header).not.toContain('useTopBannerHeight');
    expect(header).not.toContain('useAddPaddedHeader');
  });
});

describe('native header routes sit below the banners (R5-279)', () => {
  it('flags every top-level route that sets headerShown: true', () => {
    for (const route of ['admin', 'grid', 'compass', 'crew-plan', 'crew-compare', 'festival-mode', 'friend-picks', 'caught', 'rate', 'wrap', 'plan-share', 'inbox', 'picks-image']) {
      expect(isNativeHeaderRoute(route)).toBe(true);
    }
    for (const route of ['(tabs)', '(auth)', 'set', 'privacy', 'meeting-point-new', 'join', 'reset-password', undefined]) {
      expect(isNativeHeaderRoute(route)).toBe(false);
    }
  });

  it('every app route that shows the native header is in the list', () => {
    const missing = readdirSync(resolve(__dirname, '../app'))
      .filter((f) => f.endsWith('.tsx') && !f.startsWith('_') && !f.startsWith('+'))
      .filter((f) => read(`app/${f}`).includes('headerShown: true'))
      .map((f) => f.replace(/\.tsx$/, ''))
      .filter((route) => !isNativeHeaderRoute(route));
    expect(missing).toEqual([]);
  });

  it('the root banner stack scrolls instead of clipping its bars', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('<ScrollView');
    expect(layout).not.toMatch(/maxHeight: '40%',\s*overflow: 'hidden'/);
  });
});

describe('Timeline segment while no set has a time (FU-P56)', () => {
  it('disables the Timeline segment and the segment is inert', () => {
    const switcher = read('components/schedule/ScheduleViewSwitcher.tsx');
    expect(switcher).toContain("disabled: o.value === 'timeline'");
    expect(read('app/(tabs)/index.tsx')).toContain('timesNotOut={!festivalHasTimedSets}');
    const segmented = read('components/SegmentedControl.tsx');
    expect(segmented).toContain('disabled={option.disabled}');
    expect(segmented).toContain('disabled: !!option.disabled');
  });
});
