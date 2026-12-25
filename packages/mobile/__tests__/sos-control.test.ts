// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import SosControl from '../components/SosControl';
import { read } from './read-source';

const mocks = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const token: object = new Proxy({}, { get: () => token });
  return {
    state,
    token,
    store: (selector: (s: Record<string, unknown>) => unknown) => selector(state),
    host: ({ children }: { children?: ReactNode }) => children ?? null,
  };
});

vi.mock('react-native', () => ({
  AccessibilityInfo: {},
  ActivityIndicator: () => null,
  Pressable: ({ testID }: { testID: string }) => `[${testID}]`,
  Text: mocks.host,
  View: mocks.host,
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: mocks.host, createAnimatedComponent: () => mocks.host },
  useAnimatedProps: () => ({}),
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
}));
vi.mock('react-native-svg', () => ({ default: mocks.host, Circle: mocks.host }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@festie/shared/stores', () => ({
  useAuthStore: mocks.store,
  useLiveLocationStore: mocks.store,
  useUIStore: mocks.store,
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => mocks.token,
  typeStyle: () => ({}),
  useTokens: () => mocks.token,
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
vi.mock('../hooks/useSosRaise', () => ({ useSosRaise: () => ({ confirmRaise: () => {}, raising: false }) }));
vi.mock('../components/EndFade', () => ({ default: () => null }));

describe('the one SOS control (DP-38)', () => {
  const control = read('components/SosControl.tsx');
  const banner = read('components/SosBanner.tsx');

  it('holds for the shared duration and names itself "Send SOS" with a hint', () => {
    expect(control).toContain('delayLongPress={SOS_CONTROL.holdMs}');
    expect(control).toContain('onLongPress={confirmRaise}');
    expect(control).toContain('accessibilityLabel={SOS_CONTROL.name}');
    expect(control).toContain('accessibilityHint={SOS_CONTROL.hint}');
  });

  it('hands the crew to the confirm, so the question names it', () => {
    expect(control).toContain('useSosCrew(crewId)');
  });

  it('opens the confirm on a screen reader double-tap, not only on the hold', () => {
    expect(control).toContain('if (screenReader) confirmRaise()');
    expect(control).toContain("addEventListener('screenReaderChanged'");
  });

  it('offers an activate action so Voice Control, Switch Control and keyboards need no hold', () => {
    expect(control).toContain("accessibilityActions={[{ name: 'activate'");
    expect(control).toContain("actionName === 'activate'");
  });

  it('gates the hold ring and the alert pulse on Reduce Motion', () => {
    expect(control).toContain('reduceMotion ? 0 : withTiming(1');
    expect(control).toContain('!alerting || reduceMotion');
  });

  it('hides the empty ring, whose round cap would draw a dot', () => {
    expect(control).toContain('strokeOpacity: hold.value > 0 ? 1 : 0');
  });

  it('is mounted by the map, crew and Now & Next screens and by no other raise button', () => {
    for (const file of ['app/(tabs)/map.tsx', 'app/(tabs)/crew.tsx', 'app/festival-mode.tsx']) {
      expect(read(file), file).toContain('<SosControl');
      expect(read(file), file).not.toContain('useSosRaise');
    }
    expect(read('components/CrewSos.tsx')).not.toContain('useSosRaise');
  });

  it('slides the incoming banner in at the medium spatial duration and flashes it twice, gated by Reduce Motion', () => {
    expect(banner).toContain('FadeInDown.duration(durationSpatial.med)');
    expect(banner).toContain('entering={reduceMotion ? undefined');
    expect(banner).toContain('withTiming(0, { duration: half })), 2)');
    expect(banner).toContain('if (!arrivalKey || reduceMotion) return;');
  });

  it('pushes the navigator below the top banners instead of overlaying headers (R3gaps-87)', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('style={styles.topBanners}');
    expect(layout).not.toContain('styles.topOverlay');
    expect(layout).not.toContain('nativeHeaderOffset');
    // In flow, painted before the navigator shell, so the banners take height and the stack starts below them.
    expect(layout.indexOf('style={styles.topBanners}')).toBeLessThan(layout.indexOf('<SafeAreaInsetsContext.Provider'));
    expect(layout).toMatch(/const barShows = [^;]*\bsosActive\b/);
    // The SOS control is not moved by the layout: screens still mount it.
    expect(layout).not.toContain('<SosControl');
  });

  it('shrinks the SOS banner to a one-line strip after the arrival, so it never covers a header', () => {
    expect(banner).toContain('const FULL_WIDTH_MS = duration.slow * 2 + 2_000');
    expect(banner).toContain('setTimeout(() => setCompactFor(arrivalKey), FULL_WIDTH_MS)');
    expect(banner).toContain('onActiveChange?.(active)');
    expect(banner).not.toContain('pillSlot');
    expect(banner).not.toMatch(/position: 'absolute'/);
  });

  it('keeps every persistent top bar to one line inside the status-bar inset plus a header top padding (FU-P4)', () => {
    const offline = read('components/OfflineBanner.tsx');
    expect(offline).not.toContain('numberOfLines={2}');
    expect(offline).not.toMatch(/paddingTop: insets\.top \+/);
  });

  it('floats on the map and stands in its own row under the crew and Now & Next bodies', () => {
    expect(control).toContain('bottom: bottomInset + BOTTOM_GAP');
    expect(control).toContain('!docked && [s.floating, {');
    expect(control).toMatch(
      /return docked \? \(\s*<View style=\{s\.docked\}>\s*<EndFade visible side="bottom" \/>\s*\{children \? <View style=\{s\.beside\}>\{children\}<\/View> : null\}\s*\{control\}\s*<\/View>\s*\) : \(\s*control\s*\);/,
    );
    // One absolute wrapper (floating); the other two are the pulse and the hold ring inside the button.
    expect(control.match(/position: 'absolute'/g)).toHaveLength(3);
    expect(control).toMatch(/floating: \{\s*position: 'absolute',/);
    const block = (name: string) => control.match(new RegExp(`\\n  ${name}: \\{[^}]*\\}`))?.[0];
    expect(block('wrap')).toContain('height: SIZE');
    expect(block('wrap')).not.toContain('position');
    // The row is the 64 pt button, spacing[1] above it and spacing[2] between it and the tab bar.
    expect(block('docked')).toContain('paddingTop: t.spacing[1]');
    expect(block('docked')).toContain('paddingBottom: t.spacing[2]');
    expect(block('docked')).not.toContain('border');
    expect(block('docked')).not.toContain('position');
    // The button keeps its corner with or without tabs beside it, and the row its height without the button.
    expect(block('docked')).toContain("justifyContent: 'flex-end'");
    expect(block('beside')).toContain('minHeight: SIZE');
    for (const file of ['app/(tabs)/crew.tsx', 'app/festival-mode.tsx']) {
      expect(read(file), file).toMatch(/<SosControl docked /);
    }
    expect(read('app/(tabs)/map.tsx')).not.toContain('docked');
  });

  it('fades the page out above the row, over the full width and without taking touches', () => {
    const fade = read('components/EndFade.tsx');
    expect(fade).toContain("bottom: { position: 'absolute', left: 0, right: 0, bottom: '100%' }");
    expect(fade).toContain('[styles.bottom, { height: t.spacing[6] }]');
    expect(fade).toContain('pointerEvents="none"');
  });

  it('ends the Now & Next body above the row, and the row above the home indicator', () => {
    const now = read('app/festival-mode.tsx');
    expect(now).toContain('const sosRow = !!currentFestival && !after && !!crewId;');
    expect(now).toContain('sosRow && { paddingBottom: insets.bottom }');
    // The last card clears the spacing[6] fade once the page is scrolled to its end.
    expect(now).toContain('paddingBottom: sosRow ? t.spacing[6] : Math.max(t.spacing[4], insets.bottom + t.spacing[2])');
    expect(now.indexOf('</ScrollView>')).toBeLessThan(now.indexOf('{sosRow ? <SosControl docked'));
  });

  describe('what stands beside the button', () => {
    const row = (sosUserId: string | null, props: { crewId?: null; docked?: boolean; children?: string }) => {
      mocks.state.user = { id: 'me' };
      mocks.state.activeSosList = sosUserId ? [{ crewId: 'c1', userId: sosUserId }] : [];
      return renderToStaticMarkup(createElement(SosControl, { crewId: 'c1', ...props }));
    };

    it('comes before the button, also while a crew member has a live SOS', () => {
      for (const sender of [null, 'friend']) {
        expect(row(sender, { docked: true, children: '[tabs]' })).toMatch(/^\[tabs\]\[sos-control\]/);
      }
    });

    it('stays while your own SOS is live, without the button', () => {
      expect(row('me', { docked: true, children: '[tabs]' })).toBe('[tabs]');
    });

    it('stands without the button before a crew has loaded', () => {
      expect(row(null, { crewId: null, docked: true, children: '[tabs]' })).toBe('[tabs]');
    });

    it('leaves nothing behind during your own SOS when there is nothing beside the button', () => {
      expect(row(null, { docked: true })).toContain('[sos-control]');
      expect(row('me', { docked: true })).toBe('');
      expect(row('me', {})).toBe('');
    });
  });
});
