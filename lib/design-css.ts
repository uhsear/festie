// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Server design module ─────────────────────────────────────────────
// The one place the server-rendered pages (festival, invite, share, status,
// legal, offline) and the transactional email read the design tokens. Values
// come from the shared token files, never from hand-copied hex, so a token
// change reaches these pages with no second edit. The build bundles the shared
// sources imported by relative path.

import { buttonSize } from '../packages/shared/src/tokens/buttons';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';
import { duration, easing, pressScale } from '../packages/shared/src/tokens/motion';
import { radii } from '../packages/shared/src/tokens/radii';
import { fontFamily, letterSpacing, wordSpacing } from '../packages/shared/src/tokens/typography';

type Palette = typeof colors | typeof colorsDaylight;

/** The CSS custom properties of one theme. Names are stable; only values change per theme. */
function themeVars(c: Palette): Record<string, string> {
  return {
    '--ds-bg': c.bg.primary,
    '--ds-card': c.bg.card,
    '--ds-border': c.border.default,
    '--ds-edge': c.border.edge,
    '--ds-quiet': c.overlay[5],
    '--ds-text': c.text.primary,
    '--ds-text-secondary': c.text.secondary,
    '--ds-text-muted': c.text.muted,
    '--ds-name-flag': c.brand.nameFlag,
    '--ds-danger': c.text.danger,
    '--ds-accent': c.accent.aqua,
    '--ds-accent-hover': c.hover.aqua,
    '--ds-accent-ink': c.text.onLightAccent,
  };
}

/** Stage (dark) values. The default, because Stage is the product's identity. */
export const stageVars = themeVars(colors);
/** Daylight values, applied only when the visitor's system asks for a light scheme. */
export const daylightVars = themeVars(colorsDaylight);

const declarations = (vars: Record<string, string>) =>
  Object.entries(vars)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');

export const stageRootCss = `:root { color-scheme: dark light; ${declarations(stageVars)} }`;
export const daylightCss = `@media (prefers-color-scheme: light) { :root { ${declarations(daylightVars)} } }`;

/**
 * The visitor's chosen theme beats the system scheme. public/page-theme.js sets data-theme on <html>
 * from the persisted choice (same key as the app). The attribute selector is more specific than the
 * media query's :root, so a chosen Stage holds on a light system and a chosen Daylight on a dark one.
 */
export const chosenThemeCss = `:root[data-theme="stage"] { color-scheme: dark; ${declarations(stageVars)} }
:root[data-theme="daylight"] { color-scheme: light; ${declarations(daylightVars)} }`;

// The shared body token has no fallback face; the server pages put the size-matched ones before system-ui.
// The Roboto faces come last: they apply only where local('Arial') misses (Android).
const FONT_BODY = "'Space Grotesk', 'Space Grotesk Fallback', 'Space Grotesk Fallback Roboto', system-ui, sans-serif";
// Built here so the shared token (the SPA stylesheet and DESIGN.md) stays as it is.
export const FONT_DISPLAY = fontFamily.displayWeb.replace(/, sans-serif$/, ", 'Clash Display Fallback Roboto', sans-serif");

// Clash Display 700 carries headings and the wordmark. Space Grotesk is one variable file per
// script subset covering 400 to 700; the unicode-range lists match
// packages/web/index.html (tests/design-css.test.ts checks this),
// so Latin Extended and Vietnamese names do not mix in fallback glyphs. Served from /fonts/.
const SPACE_GROTESK_SUBSETS = [
  ['vietnamese', 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB'],
  ['latin-ext', 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF'],
  ['latin', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'],
] as const;

// Size-matched system faces, so the text shows at web-font metrics and does not shift when the web font
// swaps in. 'Space Grotesk Fallback' is wider than the face in packages/web/index.html (101%): at 101% the
// support page still wrapped one line differently after the swap (0.11 shift), at 104% the legal and festival
// pages measured at most 0.009. 'Clash Display Fallback' is weight-matched to the 700 face (h1 and the
// wordmark): a regular-weight fallback left a 0.03 shift on the festival page, this one measured 0.
// local() needs Arial (Windows, macOS, most Linux). Android ships Roboto and no Arial, so the two Roboto
// faces below size the same fallbacks to Roboto. Chrome on an Android emulator measured the festival page
// at 0.031 CLS (16 of 16 runs) with a late web font before them and about 0 (0.0002) after.
const SPACE_GROTESK_FALLBACK = `@font-face { font-family: 'Space Grotesk Fallback'; src: local('Arial'); size-adjust: 104%; ascent-override: 92%; descent-override: 25%; line-gap-override: 0%; font-display: swap; }`;
const CLASH_DISPLAY_FALLBACK = `@font-face { font-family: 'Clash Display Fallback'; src: local('Arial Bold'), local('Arial-BoldMT'); font-weight: 700; size-adjust: 108.4%; ascent-override: 89%; descent-override: 24%; line-gap-override: 0%; font-display: swap; }`;

/** The web faces only. They need an app address, so the saved export, which is opened from a folder, leaves them out. */
export const webFontFaceCss = [
  `@font-face { font-family: 'Clash Display'; font-style: normal; font-weight: 700; font-display: swap; src: url('/fonts/clash-display/clash-display-700.woff2') format('woff2'); }`,
  ...SPACE_GROTESK_SUBSETS.map(
    ([subset, range]) =>
      `@font-face { font-family: 'Space Grotesk'; font-style: normal; font-weight: 400 700; font-display: swap; src: url('/fonts/space-grotesk/space-grotesk-${subset}.woff2') format('woff2'); unicode-range: ${range}; }`,
  ),
].join('\n');

const SPACE_GROTESK_FALLBACK_ROBOTO = `@font-face { font-family: 'Space Grotesk Fallback Roboto'; src: local('Roboto'); size-adjust: 107%; ascent-override: 92%; descent-override: 27.3%; line-gap-override: 0%; font-display: swap; }`;
const CLASH_DISPLAY_FALLBACK_ROBOTO = `@font-face { font-family: 'Clash Display Fallback Roboto'; src: local('Roboto'); font-weight: 700; size-adjust: 113.8%; ascent-override: 78%; descent-override: 22%; line-gap-override: 0%; font-display: swap; }`;

export const fontFaceCss = [webFontFaceCss, SPACE_GROTESK_FALLBACK, CLASH_DISPLAY_FALLBACK, SPACE_GROTESK_FALLBACK_ROBOTO, CLASH_DISPLAY_FALLBACK_ROBOTO].join('\n');

export const baseCss = `* { box-sizing: border-box; }
body { margin: 0; background: var(--ds-bg); color: var(--ds-text); font-family: ${FONT_BODY}; line-height: 1.5; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
h1, h2, h3, h4, h5, h6 { font-weight: 600; line-height: 1.2; text-wrap: balance; }
h1 { font-family: ${FONT_DISPLAY}; font-weight: 700; letter-spacing: ${letterSpacing.display}em; word-spacing: ${wordSpacing.display}em; }
p, li { text-wrap: pretty; }
time, .ds-time { font-variant-numeric: tabular-nums; }`;

/** The value of `transition` for these properties: the small step of the kit, on its one curve. */
const moves = (...properties: string[]) => properties.map((property) => `${property} ${duration.fast}ms ${easing.out.css}`).join(', ');

// The large button of the app (52 high, 18 at the sides, 16/700), for a link and for a form button. The 8px above and
// below show only when a long label wraps. The words grow to 130 percent, as in the app. Reduce Motion keeps the fade.
export const ctaCss = `.ds-cta { display: inline-flex; align-items: center; justify-content: center; gap: 8px; max-width: 100%; min-height: ${buttonSize.lg.height}px; padding: 8px ${buttonSize.lg.side}px; border: 0; border-radius: ${radii.pill}px; background: var(--ds-accent); color: var(--ds-accent-ink); font-family: inherit; font-size: min(${buttonSize.lg.text / 16}rem, 20.8px); font-weight: 700; line-height: 1.25; text-align: center; text-decoration: none; overflow-wrap: anywhere; cursor: pointer; transition: ${moves('background-color', 'border-color', 'scale')}; }
@media (hover: hover) { .ds-cta:hover { background: var(--ds-accent-hover); } }
.ds-cta:active { scale: ${pressScale}; }
.ds-cta:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .ds-cta:active { scale: 1; } }`;

/**
 * The second button, used as `class="ds-cta ds-cta-outline"`, with the 70% aqua border of the app's secondary button.
 * Only pages that show one add it, after `designCss`. Without color-mix() the border falls back to the text colour.
 */
export const ctaOutlineCss = `.ds-cta-outline { background: transparent; color: var(--ds-text); border: 1px solid; border-color: color-mix(in srgb, var(--ds-accent) 70%, transparent); font-weight: 600; }
@media (hover: hover) { .ds-cta-outline:hover { background: transparent; border-color: var(--ds-accent); } }`;

/** The quiet button, used as `class="ds-cta ds-cta-quiet"`, in the app's standard size (44 high, 14/600). A page adds it as it adds the outline. */
export const ctaQuietCss = `.ds-cta-quiet { min-height: ${buttonSize.md.height}px; padding: 6px ${buttonSize.md.side}px; background: var(--ds-quiet); color: var(--ds-text); font-size: ${buttonSize.md.text / 16}rem; font-weight: 600; }
@media (hover: hover) { .ds-cta-quiet:hover { background: color-mix(in srgb, var(--ds-text) 16%, transparent); } }`;

/** The legal row: 6 between the links and 3 inside, and at least 44 wide, so a short word is still easy to touch. */
export const linksCss = `.ds-links { display: flex; flex-wrap: wrap; gap: 0 6px; margin-inline: -3px; }
.ds-links a { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0 3px; color: var(--ds-text-secondary); font-size: 0.875rem; text-decoration: none; }
.ds-links a:hover { text-decoration: underline; text-underline-offset: 3px; }
.ds-links a:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }`;

/**
 * The parts that only inform. `.ds-stage` takes the stage colour as `--stage` in its style attribute; `.ds-face` takes
 * the person's `background` and ink `color` there. Its rim is white in both themes, so a faint line keeps the edge on a light page.
 */
export const partsCss = `.ds-label { color: var(--ds-text-secondary); font-size: 0.875rem; font-weight: 600; }
.ds-stage { display: inline-flex; gap: 8px; min-width: 0; max-width: 100%; font-size: 0.875rem; line-height: 1.3; overflow-wrap: anywhere; }
.ds-stage::before { content: ""; flex: none; width: 4px; margin-block: 0.15em; border-radius: 2px; background: var(--stage, var(--ds-text-secondary)); print-color-adjust: exact; }
.ds-face { display: inline-grid; place-items: center; flex: none; width: 2rem; height: 2rem; overflow: hidden; border: 2px solid ${colors.text.onAccent}; border-radius: 50%; background: var(--ds-card); color: var(--ds-text); font-size: 0.75rem; font-weight: 700; line-height: 1; box-shadow: 0 0 0 1px ${colors.shade[6]}; }
.ds-face + .ds-face { margin-left: -8px; }
.ds-card { padding: 16px; border: 1px solid var(--ds-edge); border-radius: ${radii.lg}px; background: var(--ds-card); }
.ds-tile { padding: 12px; border-radius: ${radii.default}px; background: var(--ds-quiet); }`;

const warningVar = (c: Palette) => `--ds-warning: ${c.accent.amber};`;

/** The amber of the offline picture, in the same four scheme blocks as `designCss`. */
export const warningCss = `:root { ${warningVar(colors)} }
@media (prefers-color-scheme: light) { :root { ${warningVar(colorsDaylight)} } }
:root[data-theme="stage"] { ${warningVar(colors)} }
:root[data-theme="daylight"] { ${warningVar(colorsDaylight)} }`;

/** Everything a server page needs inside one `<style>`: tokens, fonts, base rules and CTA. */
export const designCss = [stageRootCss, daylightCss, chosenThemeCss, fontFaceCss, baseCss, ctaCss].join('\n');

/** Icons and the browser-bar colour, one per scheme, for the `<head>` of every server page. */
export const headSnippet = [
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml" media="(prefers-color-scheme: dark)">',
  '<link rel="icon" href="/favicon-daylight.svg" type="image/svg+xml" media="(prefers-color-scheme: light)">',
  '<link rel="icon" href="/favicon.ico" sizes="48x48">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  `<meta name="theme-color" content="${colors.bg.primary}" media="(prefers-color-scheme: dark)">`,
  `<meta name="theme-color" content="${colorsDaylight.bg.primary}" media="(prefers-color-scheme: light)">`,
].join('\n');

/**
 * Email clients drop CSS variables and rgba, so email takes solid hex. `emailColors` (Daylight) goes inline,
 * so a client that drops the style block shows a light mail; `emailColorsDark` (Stage) is its dark-scheme
 * override. The button is Stage aqua with dark ink in both, not the deep green of Daylight: at 12:1 it is the one
 * pair that survives a mail app that changes colours by itself. That pair and the 4.5:1 pairs are tested.
 */
export const emailColors = {
  ground: colorsDaylight.bg.primary,
  card: colorsDaylight.bg.card,
  text: colorsDaylight.text.primary,
  textSecondary: colorsDaylight.text.secondary,
  textMuted: colorsDaylight.text.muted,
  link: colorsDaylight.accent.aqua,
  accent: colors.accent.aqua,
  accentInk: colors.text.onLightAccent,
  danger: colorsDaylight.text.danger,
} as const;

export const emailColorsDark = {
  ground: colors.bg.primary,
  card: colors.bg.secondary,
  text: colors.text.primary,
  textSecondary: colors.text.secondary,
  textMuted: colors.text.muted,
  link: colors.accent.aqua,
  accent: colors.accent.aqua,
  accentInk: colors.text.onLightAccent,
  danger: colors.text.danger,
} as const;
