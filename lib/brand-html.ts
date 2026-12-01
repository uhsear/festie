// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Brand marks for server pages ─────────────────────────────────────
// The Trail F mark and lockups, drawn inline so no page makes an image request. The geometry comes
// from the shared package, the colours from the `--ds-*` properties that lib/design-css.ts sets for
// Stage and, under a light scheme, Daylight. Every page that calls these functions also needs
// `brandCss`. The lockups are composed from the shared mark and wordmark paths: the horizontal lockup
// is the mark as the F plus "ESTIE", the stacked lockup is the mark above the full word. Placement
// uses <g transform>, never a nested <svg>, because `.ds-lockup svg` in designCss would size one.

import {
  FESTIE_MARK_VIEWBOX,
  FESTIE_WORDMARK_PATH,
  festieMarkStepsSvgBody,
} from '../packages/shared/src/brand/festieMark';
import { escapeHtml } from './helpers/sanitize.js';

export type BrandVariant = 'mark' | 'horizontal' | 'stacked';

const MARK_BODY = festieMarkStepsSvgBody({
  old: 'var(--ds-trail-old)',
  mid: 'var(--ds-trail-mid)',
  new: 'var(--ds-text)',
  head: 'var(--ds-accent)',
});
// In the horizontal lockup every step is ink and only the head keeps the accent, so the F weighs as much as "ESTIE".
const INK_MARK_BODY = festieMarkStepsSvgBody({
  old: 'var(--ds-text)',
  mid: 'var(--ds-text)',
  new: 'var(--ds-text)',
  head: 'var(--ds-accent)',
});
const wordPath = (d: string) => `<path fill="var(--ds-text)" fill-rule="evenodd" d="${d}"/>`;
// The wordmark's first sub-path is the F. The horizontal lockup draws the mark in its place.
const WORD_AFTER_F = FESTIE_WORDMARK_PATH.slice(FESTIE_WORDMARK_PATH.indexOf('Z') + 1);

// The mark's F fills 128..384 x 96..416 of its box. Scale 5/16 makes the stroke 20 units, the wordmark's.
const HORIZONTAL_BODY = `<g transform="translate(-20 -10) scale(0.3125)">${INK_MARK_BODY}</g><g transform="translate(15 0)">${wordPath(WORD_AFTER_F)}</g>`;
const STACKED_BODY = `<g transform="translate(32.5 -55) scale(0.78125)">${MARK_BODY}</g><g transform="translate(0 290)">${wordPath(FESTIE_WORDMARK_PATH)}</g>`;

const SVG_OPEN = 'xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Festie"';

const SVG_BY_VARIANT: Record<BrandVariant, string> = {
  mark: `<svg class="ds-brand ds-brand-mark" ${SVG_OPEN} viewBox="${FESTIE_MARK_VIEWBOX}">${MARK_BODY}</svg>`,
  horizontal: `<svg class="ds-brand ds-brand-horizontal" ${SVG_OPEN} viewBox="0 0 480 140">${HORIZONTAL_BODY}</svg>`,
  stacked: `<svg class="ds-brand ds-brand-stacked" ${SVG_OPEN} viewBox="0 0 465 430">${STACKED_BODY}</svg>`,
};

/** The inline SVG for one variant. Use it where nothing links home, such as a saved export. */
export function brandSvg(variant: BrandVariant): string {
  return SVG_BY_VARIANT[variant];
}

/** The brand as a link, `href` defaulting to the site root. The page needs `brandCss`. */
export function brandLinkHtml(variant: BrandVariant, href = '/'): string {
  return `<a class="ds-lockup" href="${escapeHtml(href)}">${SVG_BY_VARIANT[variant]}</a>`;
}

/**
 * Sizes at or above the kit's minimums (mark 32 px, horizontal lockup 120 px wide, stacked 64 px wide).
 * The selectors beat `.ds-lockup svg` in designCss, so the order of the two blocks does not matter.
 */
export const brandCss = `.ds-lockup { display: inline-flex; align-items: center; color: var(--ds-text); text-decoration: none; }
.ds-lockup:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 3px; }
.ds-lockup svg.ds-brand-mark, svg.ds-brand-mark { width: 2rem; height: 2rem; }
.ds-lockup svg.ds-brand-horizontal { width: 9.6rem; height: auto; aspect-ratio: 480 / 140; }
.ds-lockup svg.ds-brand-stacked { width: 7.5rem; height: auto; aspect-ratio: 465 / 430; }`;
