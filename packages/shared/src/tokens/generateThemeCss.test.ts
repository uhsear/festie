import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { generateThemeCss, themeDeclarations, daylightDeclarations } from './generateThemeCss';
import { colors } from './colors';
import { colorsDaylight } from './colorsDaylight';
import { fontSize, typeRoles } from './typography';
import { spacing } from './spacing';
import { radii } from './radii';
import { duration, durationEffects, durationSpatial, spring, pressScale, stagger, staggerDelay } from './motion';
import { elevation } from './elevation';

// ─────────────────────────────────────────────────────────────────────────────
// Token-sync guard (replaces the old token-sync.test that read the now-deleted
// hand-maintained theme.css @theme block). The TS tokens are the single source
// of truth; packages/web/src/styles/theme.generated.css is emitted from them by
// generateThemeCss() and @import-ed by theme.css. These tests pin that:
//   1. the generator emits each token's literal value, and
//   2. the COMMITTED generated file equals the generator output — so editing a
//      token without re-running `npm run gen:theme` fails CI.
// ─────────────────────────────────────────────────────────────────────────────

function declMap(): Map<string, string> {
  return new Map(themeDeclarations());
}

describe('generateThemeCss — emits TS token literals', () => {
  const m = declMap();

  it('colors map to their TS literals', () => {
    expect(m.get('--color-bg-primary')).toBe(colors.bg.primary);
    expect(m.get('--color-accent-aqua')).toBe(colors.accent.aqua);
    expect(m.get('--color-accent-coral')).toBe(colors.accent.coral);
    expect(m.get('--color-accent-coral-strong')).toBe(colors.accent.coralStrong);
    expect(m.get('--color-priority-must')).toBe(colors.priority.must);
    expect(m.get('--color-coral-ring')).toBe(colors.ring.coral);
    expect(m.get('--color-stage-fallback')).toBe(colors.stage.fallback);
    expect(m.get('--color-day-tab-active')).toBe(colors.dayTab.active);
    expect(m.get('--shadow-glow-aqua')).toBe(colors.glow.aqua);
    expect(m.get('--color-clash')).toBe(colors.clash.mark);
    expect(m.get('--color-clash-tint')).toBe(colors.clash.tint);
  });

  it('theme-only colours map to their TS literals (moved out of theme.css)', () => {
    expect(m.get('--text-on-light-accent')).toBe(colors.text.onLightAccent);
    expect(m.get('--color-bg-chrome')).toBe(colors.bg.chrome);
    expect(m.get('--color-bg-disabled')).toBe(colors.bg.disabled);
    expect(m.get('--shadow-sticky')).toBe(colors.shadow.sticky);
    expect(m.get('--color-accent-aqua-hover')).toBe(colors.hover.aqua);
    expect(m.get('--color-accent-coral-strong-hover')).toBe(colors.hover.coralStrong);
    expect(m.get('--color-coral-tint-text')).toBe(colors.tint.coralText);
    expect(m.get('--detail-glass-bg')).toBe(colors.glass.detail);
    expect(m.get('--menu-panel-bg')).toBe(colors.glass.panel);
    expect(m.get('--skeleton-base')).toBe(colors.skeleton.base);
    expect(m.get('--skeleton-hi')).toBe(colors.skeleton.hi);
    expect(m.get('--color-live-fill')).toBe(colors.live.fill);
    expect(m.get('--color-live-text')).toBe(colors.live.text);
    expect(m.get('--color-live-ring')).toBe(colors.live.ring);
    expect(m.get('--color-map-self')).toBe(colors.map.self);
  });

  it('the chosen look, the hairline and the flag time are emitted, the colours in both themes', () => {
    const day = new Map(daylightDeclarations());
    for (const [name, night, light] of [
      ['--color-bg-chosen', colors.bg.chosen, colorsDaylight.bg.chosen],
      ['--color-text-chosen', colors.text.chosen, colorsDaylight.text.chosen],
      ['--color-border-edge', colors.border.edge, colorsDaylight.border.edge],
    ] as const) {
      expect([m.get(name), day.get(name)], name).toEqual([night, light]);
    }
    expect(m.get('--duration-flag')).toBe(`${duration.flag}ms`);
  });

  it('px ramps convert to the expected rem values', () => {
    // 16px base: 10/16 = 0.625rem, 48/16 = 3rem.
    expect(m.get('--font-size-10')).toBe('0.625rem');
    expect(m.get('--font-size-16')).toBe(`${fontSize[16] / 16}rem`);
    expect(m.get('--font-size-48')).toBe('3rem');
    expect(m.get('--space-1')).toBe('0.25rem');
    expect(m.get('--space-4')).toBe(`${spacing[4] / 16}rem`);
    expect(m.get('--space-20')).toBe('5rem');
  });

  it('press scale, pulse duration and image outline come from the tokens', () => {
    expect(pressScale).toBe(0.96);
    expect(m.get('--press-scale')).toBe(String(pressScale));
    expect(m.get('--duration-pulse')).toBe(`${duration.pulse}ms`);
    expect(m.get('--color-outline-image')).toBe(colors.outline.image);
    expect(new Map(daylightDeclarations()).get('--color-outline-image')).toBe(colorsDaylight.outline.image);
    expect(stagger).toEqual({ stepMs: 30, maxItems: 8 });
    expect(m.get('--stagger-step')).toBe('30ms');
    expect(m.get('--stagger-last')).toBe('7');
  });

  it('staggerDelay steps 30 ms and stops at the eighth item', () => {
    expect([0, 1, 7, 8, 40, -3].map(staggerDelay)).toEqual([0, 30, 210, 210, 210, 0]);
  });

  it('elevation tokens carry iOS shadow props and an Android elevation, high above low', () => {
    for (const e of [elevation.low, elevation.high]) {
      expect(e.shadowColor).toBe('#000');
      expect(e.elevation).toBeGreaterThan(0);
    }
    expect(elevation.high.elevation).toBeGreaterThan(elevation.low.elevation);
    expect(elevation.high.shadowRadius).toBeGreaterThan(elevation.low.shadowRadius);
  });

  it('radii emit px with the uppercase DEFAULT key', () => {
    expect(m.get('--radius-xs')).toBe(`${radii.xs}px`);
    expect(m.get('--radius-DEFAULT')).toBe(`${radii.default}px`);
    expect(m.get('--radius-pill')).toBe('999px');
  });

  it('the bare rounded class is the 12px corner, not the 4px of Tailwind', () => {
    expect(m.get('--radius')).toBe('12px');
  });

  it('Tailwind radius names grow with size (rounded-xl larger than rounded-lg)', () => {
    expect(m.get('--radius-lg')).toBe(`${radii.default}px`);
    expect(m.get('--radius-xl')).toBe(`${radii.lg}px`);
    expect(radii.lg).toBeGreaterThan(radii.default);
  });

  it('the off-ramp 11/13 sizes are NOT generated (stay hand-authored in theme.css)', () => {
    expect(m.has('--font-size-11')).toBe(false);
    expect(m.has('--font-size-13')).toBe(false);
  });

  it('confidence + delivery colours map to their TS literals', () => {
    expect(m.get('--color-confidence-live')).toBe(colors.confidence.live);
    expect(m.get('--color-confidence-aging')).toBe(colors.confidence.aging);
    expect(m.get('--color-confidence-stale')).toBe(colors.confidence.stale);
    expect(m.get('--color-confidence-dark')).toBe(colors.confidence.dark);
    expect(m.get('--color-delivery-local')).toBe(colors.delivery.local);
    expect(m.get('--color-delivery-sent')).toBe(colors.delivery.sent);
    expect(m.get('--color-delivery-failed')).toBe(colors.delivery.failed);
  });

  it('emits one scrim token, 60% black, in both themes', () => {
    expect(colors.scrim).toBe('rgba(0, 0, 0, 0.6)');
    expect(colorsDaylight.scrim).toBe('rgba(0, 0, 0, 0.6)');
    expect(m.get('--color-scrim')).toBe('rgba(0, 0, 0, 0.6)');
  });

  it('the axis-named duration groups emit in ms beside the untouched base scale', () => {
    // The base scale is unchanged — the split is additive, so nothing that
    // already reads --duration-fast|med|slow moves.
    expect(m.get('--duration-fast')).toBe(`${duration.fast}ms`);
    expect(m.get('--duration-med')).toBe(`${duration.med}ms`);
    expect(m.get('--duration-slow')).toBe(`${duration.slow}ms`);
    expect(m.get('--duration-effects-fast')).toBe(`${durationEffects.fast}ms`);
    expect(m.get('--duration-effects-med')).toBe(`${durationEffects.med}ms`);
    expect(m.get('--duration-effects-slow')).toBe(`${durationEffects.slow}ms`);
    expect(m.get('--duration-spatial-fast')).toBe(`${durationSpatial.fast}ms`);
    expect(m.get('--duration-spatial-med')).toBe(`${durationSpatial.med}ms`);
    expect(m.get('--duration-spatial-slow')).toBe(`${durationSpatial.slow}ms`);
  });

  it('spatial motion settles slower than effects at every rung', () => {
    // The published guidance the split encodes. If someone "tidies" the two
    // groups into the same numbers, the split has stopped meaning anything.
    expect(durationSpatial.fast).toBeGreaterThan(durationEffects.fast);
    expect(durationSpatial.med).toBeGreaterThan(durationEffects.med);
    expect(durationSpatial.slow).toBeGreaterThan(durationEffects.slow);
  });

  it('the spring preset carries no `duration` (Reanimated 4 perceptual-duration trap)', () => {
    // withSpring's `duration` is PERCEPTUAL in Reanimated 4: real settle time
    // runs ~1.5x longer. The preset uses the physical mass/stiffness/damping
    // form so the trap cannot apply. Guard that it stays that way.
    expect(spring.touch).not.toHaveProperty('duration');
    expect(Object.keys(spring.touch).sort()).toEqual(['damping', 'mass', 'stiffness']);
    // Underdamped (z < 1) so spatial motion may overshoot, but not floppy.
    const z = spring.touch.damping / (2 * Math.sqrt(spring.touch.stiffness * spring.touch.mass));
    expect(z).toBeGreaterThan(0.7);
    expect(z).toBeLessThan(1);
  });

  it('the numeral type role is NOT generated (type roles stay hand-authored)', () => {
    // The generator emits the primitive ramp only; the eight (now nine) type
    // roles are @utility classes in theme.css. type-numeral is one of them.
    expect(m.has('--type-numeral')).toBe(false);
    expect(typeRoles.numeral.numeric).toBe('tabular-nums');
  });

  it('renders a single @theme block with no duplicate declarations', () => {
    const css = generateThemeCss();
    expect(css).toContain('@theme {');
    const names = themeDeclarations().map(([n]) => n);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('generateThemeCss — Daylight override block', () => {
  const day = new Map(daylightDeclarations());

  it('overrides colours with the daylight palette', () => {
    expect(day.get('--color-bg-primary')).toBe(colorsDaylight.bg.primary);
    expect(day.get('--color-bg-primary')).not.toBe(colors.bg.primary);
    expect(day.get('--color-text-primary')).toBe(colorsDaylight.text.primary);
    expect(day.get('--shadow-glow-aqua')).toBe(colorsDaylight.glow.aqua);
  });

  it('emits the theme-only colours from the daylight palette', () => {
    expect(day.get('--text-on-light-accent')).toBe(colorsDaylight.text.onLightAccent);
    expect(day.get('--color-bg-chrome')).toBe(colorsDaylight.bg.chrome);
    expect(day.get('--color-live-fill')).toBe(colorsDaylight.live.fill);
    expect(day.get('--skeleton-base')).toBe(colorsDaylight.skeleton.base);
    expect(day.get('--shadow-sticky')).toBe(colorsDaylight.shadow.sticky);
  });

  it('emits the clash token from the daylight palette', () => {
    expect(day.get('--color-clash')).toBe(colorsDaylight.clash.mark);
    expect(day.get('--color-clash-tint')).toBe(colorsDaylight.clash.tint);
  });

  it('only redeclares names that the dark @theme block also declares', () => {
    const dark = new Map(themeDeclarations());
    for (const name of day.keys()) expect(dark.has(name), name).toBe(true);
  });

  it('is emitted after @theme as a data-theme=daylight root block', () => {
    const css = generateThemeCss();
    const at = css.indexOf(":root[data-theme='daylight'] {");
    expect(at).toBeGreaterThan(css.indexOf('@theme {'));
    expect(css.slice(at)).toContain(`--color-bg-primary: ${colorsDaylight.bg.primary};`);
  });

  it('holds every colour that differs from the dark theme, and none that is the same', () => {
    const dark = new Map(themeDeclarations());
    const css = generateThemeCss();
    const block = css.slice(css.indexOf(":root[data-theme='daylight'] {"));
    const same = [...day].filter(([name, value]) => dark.get(name) === value);
    expect(same.length).toBeGreaterThan(0);
    for (const [name, value] of day) {
      expect(block.includes(`\n  ${name}: ${value};`), name).toBe(dark.get(name) !== value);
    }
  });
});

describe('committed theme.generated.css is in sync with the tokens', () => {
  function findGeneratedCss(): string | undefined {
    const candidates = [
      resolve(process.cwd(), '../web/src/styles/theme.generated.css'),
      resolve(process.cwd(), 'packages/web/src/styles/theme.generated.css'),
      resolve(process.cwd(), 'web/src/styles/theme.generated.css'),
    ];
    return candidates.find(existsSync);
  }

  it('matches generateThemeCss() byte-for-byte (run gen:theme after editing tokens)', () => {
    const path = findGeneratedCss();
    expect(path, `theme.generated.css not found from cwd ${process.cwd()}`).toBeDefined();
    const onDisk = readFileSync(path!, 'utf8').replace(/\r\n/g, '\n');
    const expected = generateThemeCss().replace(/\r\n/g, '\n');
    expect(onDisk).toBe(expected);
  });
});
