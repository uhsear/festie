// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Brand marks for server pages ─────────────────────────────────────
// The flag mark and the two names, drawn inline so no page makes an image request. The geometry comes
// from the shared package, the colours from the `--ds-*` properties that lib/design-css.ts sets for
// Stage and, under a light scheme, Daylight. Every page that draws the brand also needs `brandCss`,
// and every page that draws a picture needs `pictureCss`.

import { FESTIE_MARK_PATH, FESTIE_MARK_VIEWBOX, festieNameArt } from '../packages/shared/src/brand/festieMark';
import { FESTIE_DISPLAY_NAME } from '../packages/shared/src/brand/festieDisplayName';
import { FESTIE_ICON_VIEWBOX, festieIconParts, type FestieIconName } from '../packages/shared/src/brand/icons';
import {
  PICTURE_LOW_WINDOW, PICTURE_QUIET_OPACITY, PICTURE_VIEWBOX, PICTURES, pictureAccent, pictureSlot, pictureSlotSmall, type PictureName,
} from '../packages/shared/src/illustrations';
import { escapeHtml } from './helpers/sanitize.js';

/** `name` is the one-line name, `display` the large one. The flag is in both, so never pair them with `mark`. */
export type BrandVariant = 'mark' | 'name' | 'display';

const brandSvgMarkup = (variant: BrandVariant, viewBox: string, parts: { fill: string; d: string }[]) =>
  `<svg class="ds-brand ds-brand-${variant}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Festie" viewBox="${viewBox}">` +
  `${parts.map((p) => `<path fill="${p.fill}" d="${p.d}"/>`).join('')}</svg>`;

const VAR_FILLS = { text: { primary: 'var(--ds-text)' }, brand: { nameFlag: 'var(--ds-name-flag)' } };
const NAME = festieNameArt(VAR_FILLS);
const DISPLAY = festieNameArt(VAR_FILLS, FESTIE_DISPLAY_NAME);

const SVG_BY_VARIANT: Record<BrandVariant, string> = {
  mark: brandSvgMarkup('mark', FESTIE_MARK_VIEWBOX, [{ fill: 'var(--ds-accent)', d: FESTIE_MARK_PATH }]),
  name: brandSvgMarkup('name', NAME.viewBox, NAME.parts),
  display: brandSvgMarkup('display', DISPLAY.viewBox, DISPLAY.parts),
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
 * Sizes at or above the kit's minimums (main mark 32 px, name 72 px wide, display name 200 px wide).
 * Each drawing has empty space around it, so a negative margin lines its ink up with the text below.
 * The caps let the drawing shrink at large text; the max-width adds both negative margins back. */
export const brandCss = `.ds-lockup { display: inline-flex; align-items: center; max-width: 100%; color: var(--ds-text); text-decoration: none; }
.ds-lockup:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
.ds-lockup svg.ds-brand-mark, svg.ds-brand-mark { width: 2rem; height: 2rem; }
.ds-lockup svg.ds-brand-name { width: 10.8rem; max-width: calc(100% + 0.8rem); height: auto; aspect-ratio: 541.3 / 143; margin-inline: -0.4rem; }
.ds-lockup svg.ds-brand-display { width: 14rem; max-width: calc(100% + 1.05rem); height: auto; aspect-ratio: 532.7 / 195.5; margin-inline: -0.525rem; }
.ds-lockup svg.ds-brand-mark { margin-left: -0.25rem; }`;

/** One picture of the shared family, decorative. The amber one needs `--ds-warning` on the page. */
export function pictureHtml(name: PictureName): string {
  const { quiet, ink, flag } = PICTURES[name];
  const flagFill = pictureAccent(name) === 'amber' ? 'var(--ds-warning)' : 'var(--ds-accent)';
  return (
    `<svg class="ds-picture" aria-hidden="true" viewBox="${PICTURE_VIEWBOX}">` +
    (quiet ? `<path fill="var(--ds-text)" fill-opacity="${PICTURE_QUIET_OPACITY}" d="${quiet}"/>` : '') +
    (ink ? `<path fill="var(--ds-text)" d="${ink}"/>` : '') +
    `<path fill="${flagFill}" d="${flag}"/></svg>`
  );
}

export const pictureCss = `.ds-picture { display: block; width: ${pictureSlot.width}px; height: ${pictureSlot.height}px; }
@media (max-height: ${PICTURE_LOW_WINDOW}px) { .ds-picture { width: ${pictureSlotSmall.width}px; height: ${pictureSlotSmall.height}px; } }`;

/** One of Festie's own icons in the current colour, decorative: the words beside it carry the meaning. `solid` is the selected or picked cut. The page needs `iconCss`. */
export function iconHtml(name: FestieIconName, solid = false): string {
  const paths = festieIconParts(name, solid).map(
    ({ d, fill, strokeWidth }) => `<path${fill ? ` fill="${fill}"` : ''}${strokeWidth ? ` stroke-width="${strokeWidth}"` : ''} d="${d}"/>`,
  );
  return (
    `<svg class="ds-icon" aria-hidden="true" viewBox="${FESTIE_ICON_VIEWBOX}" fill="${solid ? 'currentColor' : 'none'}" fill-rule="evenodd"` +
    ` stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`
  );
}

/** 16 beside a fact or in a quiet button, 20 in the large button, and it grows with the text. */
export const iconCss = `.ds-icon { flex: none; width: 1rem; height: 1rem; }
.ds-cta:not(.ds-cta-quiet) .ds-icon { width: 1.25rem; height: 1.25rem; }`;

/** For a left-aligned page: the dead-link drawing has empty space at its left, so this puts its ink on the text edge. */
export const pictureStartCss = `${pictureCss}
.ds-picture { transform: translateX(-3.3%); }`;
