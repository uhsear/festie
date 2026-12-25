// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Helpers shared by the server-rendered public pages: the pick share page
 * (routes/share.ts) and the festival page (lib/festival-page.ts). `pageHead`
 * builds the <head> of every server page.
 */

import { clothPath } from '../../packages/shared/src/brand/cloth';
import { colors } from '../../packages/shared/src/tokens/colors';
import { fontFamily, wordSpacing } from '../../packages/shared/src/tokens/typography';
import { inkOn } from '../../packages/shared/src/utils/lockscreenModel';
import { FONT_DISPLAY, headSnippet, partsCss } from '../design-css.js';
import { pageThemeInlineTag } from '../page-theme-script.js';
import { CLOCK_TIME_RE } from './share-og-image.js';
import { formatClock12 } from '../time-zone.js';

const ICON_HEAD = headSnippet.split('\n').join('\n  ');
const THEME_COLOR_HEAD = headSnippet
  .split('\n')
  .filter((line) => line.startsWith('<meta name="theme-color"'))
  .join('\n  ');

type PageHeadArgs = {
  /** Already HTML-escaped; ` · Festie` is added here. */
  title: string;
  css: string;
  /** The page's own description, robots, og and canonical tags. */
  extra?: string;
  /** false leaves out the icon links and keeps the browser-bar colours. */
  icons?: boolean;
  nonceAttr?: string;
};

// The theme script follows the <style>, so it can start loading the fallback faces that the style declares.
export function pageHead({ title, css, extra = '', icons = true, nonceAttr = '' }: PageHeadArgs) {
  return `<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} · Festie</title>
  ${icons ? ICON_HEAD : THEME_COLOR_HEAD}${extra && `\n  ${extra}`}
  <style${nonceAttr}>${css}
  </style>
  ${pageThemeInlineTag(nonceAttr)}
</head>`;
}

export function getStageNameById(stages: any, stageId: any) {
  const stage = (stages || []).find((s: any) => s.id === stageId);
  return stage?.name || 'Stage TBA';
}

export function getStageColorById(stages: any, stageId: any) {
  const stage = (stages || []).find((s: any) => s.id === stageId);
  return stage?.color || colors.stage.fallback;
}

// Sanitize CSS color values to prevent style injection
export function sanitizeColor(color: any): string {
  // Only allow hex colors
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : colors.stage.fallback;
}

// `9:30 PM – 10:45 PM`, `9:30 PM` with no end, `TBA` with no valid start.
export function shareTimeText(start: any, end: any) {
  if (!CLOCK_TIME_RE.test(String(start || ''))) return 'TBA';
  return formatClock12(start) + (CLOCK_TIME_RE.test(String(end || '')) ? ` – ${formatClock12(end)}` : '');
}

/** The frame of a page with a cloth: a centred column of 44rem, the buttons, the facts and the small lines. A wider page sets `--half`. */
export const pageFrameCss = `body { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; padding: 0 max(16px, calc(50% - var(--half, 22rem))) 16px; overflow-x: hidden; }
main { flex: 1 0 auto; }
footer { padding-top: 32px; }
.ds-fact { margin: 0 0 16px; line-height: 1.45; }
.ds-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.ds-acts .ds-cta { flex: 1 1 auto; }
.ds-hint { margin: 12px 0 0; color: var(--ds-text-secondary); font-size: 0.875rem; line-height: 1.4; overflow-wrap: anywhere; }
@media (min-width: 700px) { body { padding-inline: max(24px, calc(50% - var(--half, 22rem))); } .ds-acts .ds-cta { flex: none; padding-inline: 24px; } }`;

/** The round face alone, at 40px, for a page that needs no other part of `partsCss`. */
export const faceCss = `${partsCss.split('\n').filter((rule) => rule.startsWith('.ds-face')).join('\n')}
.ds-face { width: 2.5rem; height: 2.5rem; font-size: 0.875rem; object-fit: cover; }`;

/** The dates for a line that starts with the festival name: "Jan 23–24" beside "Moonlit Orchard Fest 2027", which already says the year. */
export function datesBeside(name: string, dateRange: string | null): string | null {
  const year = /^[^,]*, (\d{4})$/.exec(dateRange ?? '')?.[1];
  return year && name.includes(year) ? dateRange!.slice(0, -`, ${year}`.length) : dateRange;
}

// The cloth of the header flag. The pole of this path stands left of the picture: CSS draws the one that shows, so it stays 12px wide.
const CLOTH_PATH = clothPath({ x: -40, y: -100, pole: 20, foot: 400, drop: 110, w: 1060, t: 100, a: 12 });

/**
 * The page title on a flag that flies out of the window. `title` and the lines `under` it are already HTML-escaped;
 * empty lines are left out. The page needs `clothCss`. Where a cloth flies, no picture stands below it.
 */
export function headerCloth({ title, under, colour }: { title: string; under: (string | null)[]; colour: string }) {
  const lines = under.filter(Boolean).map((line) => `<p>${line}</p>`).join('');
  return `<div class="ds-cloth" style="--cloth: ${colour}; --ink: ${inkOn(colour)}"><div class="ds-flag" aria-hidden="true"><svg viewBox="0 0 1000 120" preserveAspectRatio="none"><path d="${CLOTH_PATH}"/></svg></div><h1>${title}</h1>${lines}</div>`;
}

// The box is as high as its words, and the flag fills it. The flag clips itself at the right edge of the window, so it
// never makes a page wider; the 60px at its left hold the lean of a tall pole. On paper and in forced colours only the words stay.
export const clothCss = `.ds-cloth { position: relative; z-index: 0; display: grid; gap: 4px; align-content: center; min-height: 72px; margin: 16px 0 24px; padding: 16px 0 max(16px, 1.4em) 24px; color: var(--ink); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.ds-cloth > * { min-width: 0; margin: 0; }
.ds-cloth h1 { font-size: 2rem; line-height: 1.12; letter-spacing: 0; }
.ds-flag { position: absolute; z-index: -1; inset: -22px calc(50% - 50vw) -18px -60px; overflow: clip; }
.ds-flag::before { content: ""; position: absolute; inset: 0 auto 0 59px; width: 12px; border-radius: 2px; background: var(--cloth); transform: skewX(-7.4deg); }
.ds-flag svg { position: absolute; left: 64px; top: 8px; width: 900px; height: calc(100% - 12px); fill: var(--cloth); transform: skewX(-7.4deg); transform-origin: 0 calc(50% - 2px); }
@media (min-width: 700px) { .ds-cloth { min-height: 96px; margin: 20px 0 28px; padding: 20px 0 24px 24px; } .ds-flag svg { width: 2400px; } }
@media (prefers-color-scheme: light) { :root:not([data-theme="stage"]) .ds-flag { filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.4)); } }
:root[data-theme="daylight"] .ds-flag { filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.4)); }
@media print, (forced-colors: active) { .ds-flag { display: none; } }
@media print { .ds-cloth { padding-left: 0; color: #000; } }`;

interface ScheduleRow {
  /** `HH:MM`, or '' when the time is not out. */
  dateTime: string;
  /** From `shareTimeText`. This and the names are already HTML-escaped. */
  timeText: string;
  artist: string;
  /** '' leaves the stage out. */
  stage: string;
  stageColor: string;
}

/** One set of a public lineup: time, stage colour, act, stage. `sign` stands after the stage. The page needs `scheduleCss`. */
export function scheduleRowHtml({ dateTime, timeText, artist, stage, stageColor }: ScheduleRow, sign = '') {
  const [start, end] = timeText.split(' – ');
  const line = `${stage && `<span class="fp-set-stage">${stage}</span>`}${sign}`;
  return `<li class="fp-set"><time class="fp-set-time"${dateTime && ` datetime="${dateTime}"`}>${start}${end ? ` <span>to ${end}</span>` : ''}</time><div class="fp-set-body" style="--stage: ${stageColor}"><div class="fp-set-artist">${artist}</div>${line && `<div class="fp-set-line">${line}</div>`}</div></li>`;
}

// The act drops under its time when large text leaves no room beside it. The em of @media is the text size of the
// browser: 17em is a 390px phone at about 145 percent, where the two times also stand on one line.
export const scheduleCss = `h2 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; margin: 0; font-family: ${FONT_DISPLAY}; font-size: 1.25rem; font-weight: 700; line-height: 1.3; word-spacing: ${wordSpacing.display}em; overflow-wrap: anywhere; }
h2 span { color: var(--ds-text-secondary); font-family: ${fontFamily.body}; font-size: 0.875rem; font-weight: 600; word-spacing: 0; }
.fp-days { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; margin-top: 24px; }
.fp-sets { list-style: none; margin: 0; padding: 0; }
.fp-set { display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 12px 0; border-top: 1px solid var(--ds-border); }
.fp-set:first-child { border-top: 0; }
.fp-set-time { flex: none; width: 5.25rem; font-weight: 600; line-height: 1.3; white-space: nowrap; }
.fp-set-time span { display: block; color: var(--ds-text-secondary); font-size: 0.875rem; font-weight: 400; line-height: 1.4; }
.fp-set-time + div { flex: 1 1 6rem; min-width: 0; overflow-wrap: anywhere; }
.fp-set-body { position: relative; padding-left: 16px; }
.fp-set-body::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 4px; border-radius: 2px; background: var(--stage); print-color-adjust: exact; }
.fp-set-artist, .fp-acts { font-family: ${FONT_DISPLAY}; font-size: 1.125rem; font-weight: 700; line-height: 1.3; word-spacing: ${wordSpacing.display}em; }
.fp-set-line { display: flex; flex-wrap: wrap; gap: 2px 16px; margin-top: 2px; font-size: 0.875rem; line-height: 1.4; }
.fp-set-stage { color: var(--ds-text-secondary); }
@media (max-width: 17em) { .fp-set-time { width: 100%; white-space: normal; } .fp-set-time span { display: inline; } }
@media print {
  :root, :root[data-theme] { --ds-bg: #fff; --ds-card: #fff; --ds-text: #000; --ds-text-secondary: #222; --ds-text-muted: #333; --ds-accent: #000; --ds-accent-ink: #fff; --ds-border: #999; }
  .fp-set { break-inside: avoid; }
  h2 { break-after: avoid; }
}`;

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

/** The festival's `YYYY-MM-DD` day dates, sorted; other date values are skipped. */
export function festivalDates(festival: any): string[] {
  return (festival.days || [])
    .map((day: any) => String(day?.date || ''))
    .filter((date: string) => ISO_DATE_RE.test(date))
    .map((date: string) => date.slice(0, 10))
    .sort();
}

// schema.org Event from raw festival values. The escapes keep a festival name
// from closing the <script> block; JSON-LD is data and does not run under the CSP.
export function buildEventJsonLd(festival: any, { shareUrl, ogUrl, description }: { shareUrl: string; ogUrl: string; description: string }) {
  // Festivals carry no start or end date of their own; the days' dates give the range.
  const dates = festivalDates(festival);
  const event: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: festival.name,
    ...(dates.length > 0 ? { startDate: dates[0], endDate: dates[dates.length - 1] } : {}),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    url: shareUrl,
    image: [ogUrl],
    description,
  };
  if (festival.location) {
    const hasGeo = Number.isFinite(festival.latitude) && Number.isFinite(festival.longitude);
    event.location = {
      '@type': 'Place',
      name: festival.location,
      address: festival.location,
      ...(hasGeo ? { geo: { '@type': 'GeoCoordinates', latitude: festival.latitude, longitude: festival.longitude } } : {}),
    };
  }
  return JSON.stringify(event).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
