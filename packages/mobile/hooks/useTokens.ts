import { useMemo } from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';
import {
  colors,
  colorsDaylight,
  spacing,
  fontSize,
  fontFamily,
  lineHeight,
  letterSpacing,
  radii,
  typeRoles,
} from '@festie/shared/tokens';
import type { TypeRoleName } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores';
import type { ThemePreference } from '@festie/shared/stores';

/**
 * The mobile design-token surface. Screens should pull tokens from here (via
 * useTokens / makeStyles) instead of re-typing values or importing scattered
 * token modules — this is the single seam the stage/daylight theme switch hooks into.
 */

/**
 * Icon-size scale. Reach for these instead of inline literals.
 *
 * New-code rule: never write `size={N}` for an Ionicons/icon where N isn't in
 * this scale. Map to the nearest step (9/11→xs, 13→compact, 15→sm, 22/26/28/32→lg,
 * 40→xl, 56/88/96→hero). The design-ratchet check fails on a numeric Ionicons size.
 *
 * Scale: 12/14/16/18/20/24/48/64. `compact` (14) and `action` (18) were promoted
 * from de-facto usage in this audit — 18 alone covers 56 row-action call sites.
 *
 *   xs: 12       — inline badge / meta-row indicators
 *   compact: 14  — inline meta/link icons
 *   sm: 16       — in-line action icons (buttons, tab icons)
 *   action: 18   — row-action icons (most-used size in the app)
 *   md: 20       — medium stand-alone controls
 *   lg: 24       — screen-level leading icons; in headers only the back arrow (header actions are md)
 *   xl: 48       — empty-state icons
 *   hero: 64     — empty-state hero icons
 */
export const iconSize = {
  xs: 12,
  compact: 14,
  sm: 16,
  action: 18,
  md: 20,
  lg: 24,
  xl: 48,
  hero: 64,
} as const;

/** Minimum touch target: 44pt on iOS, 48dp on Android. */
export const minTarget = Platform.OS === 'android' ? 48 : 44;

export const tokens = {
  colors,
  spacing,
  fontSize,
  fontFamily,
  lineHeight,
  letterSpacing,
  radii,
  typeRoles,
  iconSize,
  minTarget,
} as const;

export type Tokens = Omit<typeof tokens, 'colors'> & { colors: typeof colors | typeof colorsDaylight };

// One token object per theme, built once so useTokens() hands out stable
// references. Stage stays the original `tokens` object.
const themedTokens: Record<ThemePreference, Tokens> = {
  stage: tokens,
  daylight: { ...tokens, colors: colorsDaylight },
};

/** Tokens for a theme. Non-React code (and tests) can call this directly. */
export function tokensForTheme(theme: ThemePreference): Tokens {
  return themedTokens[theme];
}

/**
 * Resolve a shared type-role's (web) font family + weight to the concrete native
 * font variant.
 *
 * The brand fonts ship as weight-specific families (e.g. `ClashDisplay-Bold`)
 * rather than a single family + a numeric `fontWeight`, so we map each role's
 * weight onto the nearest available cut:
 *   - display roles  -> Clash Display (500 / 600 / 700; every display role is 700)
 *   - body roles     -> Space Grotesk (400 / 500 / 600 / 700)
 *
 * Space Grotesk has two sets of names. iOS uses the PostScript names inside the font files,
 * which the binary embeds (expo-font in app.json), so they resolve from the first layout.
 * iOS keeps the size it measured for text laid out in a face that was still missing, so a name that
 * only exists after `useFonts` (app/_layout.tsx) leaves that text clipped. Android and web use
 * the names `useFonts` registers.
 *
 * Returns undefined for an unrecognized family so we fall back to the system
 * font instead of pointing at a face that was never loaded.
 */
function nativeFontFamily(family: string, weight: number): string | undefined {
  if (family.includes('Clash Display')) {
    if (weight >= 700) return 'ClashDisplay-Bold';
    if (weight >= 600) return 'ClashDisplay-Semibold';
    return 'ClashDisplay-Medium';
  }
  if (family.includes('Space Grotesk')) {
    const ios = Platform.OS === 'ios';
    if (weight >= 700) return ios ? 'SpaceGrotesk-Bold' : 'SpaceGrotesk_700Bold';
    if (weight >= 600) return ios ? 'SpaceGrotesk-SemiBold' : 'SpaceGrotesk_600SemiBold';
    if (weight >= 500) return ios ? 'SpaceGrotesk-Medium' : 'SpaceGrotesk_500Medium';
    return ios ? 'SpaceGrotesk-Regular' : 'SpaceGrotesk_400Regular';
  }
  return undefined;
}

/**
 * Convert a named Stagelight type role into a React Native text style.
 * fontFamily resolves to the brand face (Clash Display for display roles, Space
 * Grotesk for body roles), under the platform's name for it (see nativeFontFamily).
 * Screens mount and lay out under the splash before `useFonts` resolves, so a
 * runtime-registered name can still be missing at the first layout. Sizes come straight from the shared ramp. `fontWeight` is
 * retained for web/iOS fidelity; on native the weighted family is authoritative.
 *
 * Pass an optional `weight` to override the role's default — the correct
 * weight-specific font cut is selected automatically (800/900 clamp to 700Bold).
 * `opts.brandFace` opts a label into Space Grotesk (labels default to the system face).
 * `opts.tabular` turns on tabular figures for ticking or aligned numbers (times, countdowns).
 * Use this instead of spreading typeStyle() and then adding a raw `fontWeight`
 * override (which is inert on native because the weighted family wins).
 *
 * @example
 *   // Wrong — fontWeight '700' does nothing on native:
 *   { ...typeStyle('caption'), fontWeight: '700' }
 *
 *   // Right — selects the Space Grotesk Bold cut:
 *   typeStyle('caption', 700)
 */
export function typeStyle(role: TypeRoleName, weight?: number, opts?: { brandFace?: boolean; tabular?: boolean }): TextStyle {
  const r = typeRoles[role];
  const resolvedWeight = weight ?? r.weight;
  // Clamp 800/900 to 700 — no loaded cut above Bold for either brand face.
  const clampedWeight = Math.min(resolvedWeight, 700);
  const style: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {
    fontSize: r.size,
    lineHeight: Math.round(r.lineHeight * r.size),
    // Negative tracking is clamped to 0 on BOTH native platforms. iOS kerns
    // after the final glyph (clipping it: "Add to calenda"); Android's
    // fractional negative letterSpacing under-measures the text node by ~one
    // glyph even in unconstrained containers ("Uploa", "Of"). The R5 negative
    // display ramp remains web-only via theme.css.
    letterSpacing: Math.max(0, r.letterSpacing * r.size),
  };
  // Native text layout can under-measure the bundled Space Grotesk label cut
  // and clip trailing glyphs even in unconstrained controls. Labels are the
  // high-risk role (buttons, legal links, compact actions), so use each OS's
  // native face there while preserving branded body/display typography.
  const family = role === 'label' && !opts?.brandFace ? undefined : nativeFontFamily(r.family, clampedWeight);
  if (family) {
    // The weight-specific family IS the weight on native. Do NOT also set
    // fontWeight: Android applies synthetic (fake) bold on top of the already
    // weighted face, drawing glyphs wider than they were measured — clipping
    // the trailing character ("Uploa", "Of"). iOS ignores it; web never
    // reaches this code path.
    style.fontFamily = family;
  } else {
    // System-font fallback: no weighted family loaded, so the numeric weight
    // is the only weight signal.
    style.fontWeight = String(resolvedWeight) as TextStyle['fontWeight'];
  }
  // Tabular figures (the `numeral` role). RN maps this onto the font's
  // OpenType `tnum` feature, which every bundled Space Grotesk weight ships,
  // so confidence/delivery figures keep column alignment while they tick.
  if ('numeric' in r && r.numeric) {
    style.fontVariant = [r.numeric];
  } else if (opts?.tabular) {
    style.fontVariant = ['tabular-nums'];
  }
  return style;
}

/**
 * Poster size path. Posters render at a fixed artboard size (their own sizes, with
 * allowFontScaling off), so only the face comes from the type system. Returns the
 * fontFamily/fontWeight that typeStyle() resolves for the weight: body (Space Grotesk)
 * by default, Clash Display when `display` is set.
 */
export function posterFont(weight: number, display = false): Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  const { fontFamily, fontWeight } = typeStyle(display ? 'display-xl' : 'body', weight);
  return { fontFamily, fontWeight };
}

/**
 * Pushed-route header title. 18 is a deliberate step between `label` (14) and `title`
 * (20): native headers need the room, and the brand face keeps the semibold cut.
 * Exception to the ramp, recorded in DESIGN.md.
 */
export const headerTitleType: TextStyle = {
  ...typeStyle('label', 600, { brandFace: true }),
  fontSize: fontSize[18],
  lineHeight: Math.round(fontSize[18] * 1.3),
};

/** The distance in "Guide me", as large as its line allows (GuidePanel). Above the ramp, so it takes only the face from it. */
export function bigNumberType(size: number): TextStyle {
  return { ...typeStyle('display-xl'), fontSize: size, lineHeight: size };
}

const TYPE_SCALE_CAPS: Partial<Record<TypeRoleName, number>> = {
  'display-xl': 1.2,
  'display-lg': 1.3,
  heading: 1.4,
  'display-sm': 1.4,
  'card-name': 1.4,
  title: 1.6,
};

/**
 * Dynamic Type cap for a role, for the Text's `maxFontSizeMultiplier` prop. Display
 * and title roles are already large, so they stop growing early and content keeps
 * its room; body, caption, label and micro return undefined and scale fully (F12).
 */
export function typeScaleCap(role: TypeRoleName): number | undefined {
  return TYPE_SCALE_CAPS[role];
}

/**
 * F12: Sensible Dynamic Type cap for fixed/single-line decorative contexts
 * (chips, pills, badges) where unbounded scaling causes truncation or layout
 * break rather than reflow. Body/notes text should scale fully — only apply
 * this to numberOfLines={1} or fixed-height containers.
 *
 * Usage: add `maxFontSizeMultiplier={MAX_FONT_SCALE}` to the Text prop.
 */
export const MAX_FONT_SCALE = 1.4;

/** OS font scale at which layouts switch to their large-text variant. */
const LARGE_TEXT_SCALE = 1.3;

export function isLargeText(fontScale: number): boolean {
  // Android reports the scale as a 32-bit float, so a 1.3 setting arrives as 1.29999995.
  return fontScale >= LARGE_TEXT_SCALE - 0.001;
}

/** True at large OS text: hide decorative images or move buttons onto their own line. */
export function useLargeText(): boolean {
  return isLargeText(useWindowDimensions().fontScale);
}

/** Returns the active theme's design tokens; a stable reference per theme. */
export function useTokens(): Tokens {
  return themedTokens[useUIStore((s) => s.theme)];
}

/**
 * Build a memoized StyleSheet from a token-aware factory. One sheet is created
 * per theme and cached, so it is not rebuilt on every render or re-typed inline
 * per screen, and flips automatically when the theme changes.
 *
 * Usage:
 *   const useStyles = makeStyles((t) => ({ container: { padding: t.spacing[4] } }));
 *   function Screen() { const s = useStyles(); ... }
 */
export function makeStyles<T extends { [K in keyof T]: ViewStyle | TextStyle | ImageStyle }>(factory: (t: Tokens) => T): () => T {
  const cache: Partial<Record<ThemePreference, T>> = {};
  return function useStyles(): T {
    const theme = useUIStore((s) => s.theme);
    return useMemo(() => (cache[theme] ??= StyleSheet.create(factory(themedTokens[theme]))), [theme]);
  };
}
