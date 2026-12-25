import { beforeEach, describe, expect, it, vi } from 'vitest';
import { colors, colorsDaylight } from '@festie/shared/tokens';

// The mobile harness is node-only (no RN transform), so stub the three
// framework seams useTokens touches: the theme store, react's useMemo (called
// outside a render here) and StyleSheet.create (identity, so sheets compare by
// the object makeStyles caches).
const storeState = { theme: 'stage' as 'stage' | 'daylight' };
vi.mock('@festie/shared/stores', () => ({
  useUIStore: (select: (s: typeof storeState) => unknown) => select(storeState),
}));
vi.mock('react', () => ({ useMemo: (fn: () => unknown) => fn() }));
const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({
  Platform: platform,
  StyleSheet: { create: <T>(s: T) => s },
  useWindowDimensions: () => ({ fontScale: 1 }),
}));

const { MAX_FONT_SCALE, isLargeText, makeStyles, posterFont, tokensForTheme, typeScaleCap, typeStyle, useTokens } =
  await import('./useTokens');

beforeEach(() => {
  storeState.theme = 'stage';
  platform.OS = 'ios';
});

describe('useTokens — theme-aware tokens', () => {
  it('returns the stage palette by default and the daylight palette when toggled', () => {
    expect(useTokens().colors).toBe(colors);
    storeState.theme = 'daylight';
    expect(useTokens().colors).toBe(colorsDaylight);
    expect(useTokens().colors.bg.primary).not.toBe(colors.bg.primary);
  });

  it('hands out the same object on every call for a given theme', () => {
    expect(useTokens()).toBe(useTokens());
    storeState.theme = 'daylight';
    expect(useTokens()).toBe(tokensForTheme('daylight'));
    expect(useTokens()).toBe(useTokens());
  });

  it('keeps every non-colour token identical across themes', () => {
    const { colors: _s, ...stage } = tokensForTheme('stage');
    const { colors: _d, ...daylight } = tokensForTheme('daylight');
    expect(daylight).toEqual(stage);
  });
});

describe('minTarget', () => {
  it('is the 44pt iOS touch target under the iOS platform stub', () => {
    expect(useTokens().minTarget).toBe(44);
  });
});

describe('makeStyles — one cached sheet per theme', () => {
  const useStyles = makeStyles((t) => ({ box: { backgroundColor: t.colors.bg.primary } }));

  it('flips colours with the theme and reuses each theme’s sheet', () => {
    const stage = useStyles();
    expect(stage.box.backgroundColor).toBe(colors.bg.primary);
    expect(useStyles()).toBe(stage);

    storeState.theme = 'daylight';
    const daylight = useStyles();
    expect(daylight).not.toBe(stage);
    expect(daylight.box.backgroundColor).toBe(colorsDaylight.bg.primary);
    expect(useStyles()).toBe(daylight);

    storeState.theme = 'stage';
    expect(useStyles()).toBe(stage);
  });
});

describe('typeStyle — Clash Display on native', () => {
  it('maps display roles to the registered ClashDisplay family and never applies negative tracking', () => {
    for (const role of ['display-xl', 'display-lg', 'heading', 'display-sm', 'card-name'] as const) {
      const style = typeStyle(role);
      expect(style.fontFamily).toBe('ClashDisplay-Bold');
      expect(style.letterSpacing).toBeGreaterThanOrEqual(0);
    }
    expect(typeStyle('heading', 500).fontFamily).toBe('ClashDisplay-Medium');
    // No Regular cut is bundled, so a lighter weight must not name one.
    expect(typeStyle('heading', 400).fontFamily).toBe('ClashDisplay-Medium');
  });
});

describe('typeStyle — label face', () => {
  it('keeps the system face for labels by default', () => {
    expect(typeStyle('label').fontFamily).toBeUndefined();
  });

  it('uses Space Grotesk for labels when brandFace is set', () => {
    const style = typeStyle('label', 600, { brandFace: true });
    expect(style.fontFamily).toBe('SpaceGrotesk-SemiBold');
    expect(style.fontWeight).toBeUndefined();
  });
});

describe('Space Grotesk names per platform', () => {
  const names = () => [400, 500, 600, 700, 900].map((weight) => typeStyle('body', weight).fontFamily);

  it('uses the names inside the embedded font files on iOS', () => {
    platform.OS = 'ios';
    expect(names()).toEqual([
      'SpaceGrotesk-Regular',
      'SpaceGrotesk-Medium',
      'SpaceGrotesk-SemiBold',
      'SpaceGrotesk-Bold',
      'SpaceGrotesk-Bold',
    ]);
  });

  it.each(['android', 'web'])('uses the names useFonts registers on %s', (os) => {
    platform.OS = os;
    expect(names()).toEqual([
      'SpaceGrotesk_400Regular',
      'SpaceGrotesk_500Medium',
      'SpaceGrotesk_600SemiBold',
      'SpaceGrotesk_700Bold',
      'SpaceGrotesk_700Bold',
    ]);
    expect(typeStyle('label', 600, { brandFace: true }).fontFamily).toBe('SpaceGrotesk_600SemiBold');
    expect(posterFont(700).fontFamily).toBe('SpaceGrotesk_700Bold');
    expect(posterFont(400).fontFamily).toBe('SpaceGrotesk_400Regular');
  });
});

describe('isLargeText — large-text layout switch', () => {
  it('turns on at OS font scale 1.3', () => {
    expect(isLargeText(1)).toBe(false);
    expect(isLargeText(1.29)).toBe(false);
    expect(isLargeText(1.3)).toBe(true);
    expect(isLargeText(2.35)).toBe(true);
  });

  it('turns on at the 32-bit float that Android reports for a 1.3 setting', () => {
    expect(isLargeText(Math.fround(1.3))).toBe(true);
  });
});

describe('typeScaleCap — per-role Dynamic Type cap', () => {
  it('caps display and title roles and leaves body roles uncapped', () => {
    expect(typeScaleCap('display-xl')).toBe(1.2);
    expect(typeScaleCap('heading')).toBe(MAX_FONT_SCALE);
    expect(typeScaleCap('display-sm')).toBe(MAX_FONT_SCALE);
    expect(typeScaleCap('card-name')).toBe(MAX_FONT_SCALE);
    expect(typeScaleCap('title')).toBe(1.6);
    expect(typeScaleCap('body')).toBeUndefined();
    expect(typeScaleCap('caption')).toBeUndefined();
    expect(typeScaleCap('label')).toBeUndefined();
  });

  it('keeps every cap in (1, 1.6] and never lets a bigger role grow more', () => {
    const order = ['display-xl', 'display-lg', 'heading', 'display-sm', 'card-name', 'title'] as const;
    const caps = order.map((role) => typeScaleCap(role));
    for (const cap of caps) {
      expect(cap).toBeGreaterThan(1);
      expect(cap).toBeLessThanOrEqual(1.6);
    }
    for (let i = 1; i < caps.length; i++) {
      expect(caps[i - 1]!).toBeLessThanOrEqual(caps[i]!);
    }
  });
});

describe('typeStyle — tabular figures', () => {
  it('adds tabular-nums only when asked, and leaves the numeral role alone', () => {
    expect(typeStyle('caption').fontVariant).toBeUndefined();
    expect(typeStyle('caption', undefined, { tabular: true }).fontVariant).toEqual(['tabular-nums']);
    expect(typeStyle('numeral').fontVariant).toEqual(['tabular-nums']);
  });
});

describe('posterFont', () => {
  it('resolves the family that typeStyle resolves, body by default and Clash when display', () => {
    expect(posterFont(700).fontFamily).toBe('SpaceGrotesk-Bold');
    expect(posterFont(400).fontFamily).toBe('SpaceGrotesk-Regular');
    expect(posterFont(700, true).fontFamily).toBe('ClashDisplay-Bold');
    expect(posterFont(600, true).fontFamily).toBe('ClashDisplay-Semibold');
  });
});
