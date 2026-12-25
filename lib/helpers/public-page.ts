// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Helpers shared by the server-rendered public pages: the pick share page
 * (routes/share.ts) and the festival page (lib/festival-page.ts). `pageHead`
 * builds the <head> of every server page, `headRowHtml` and `LEGAL_LINKS_HTML`
 * its first and last row, and `messagePage` a whole page that says one thing.
 */

import { pictureAccent, type PictureName } from '../../packages/shared/src/illustrations';
import { brandCss, brandLinkHtml, pictureCss, pictureHtml } from '../brand-html.js';
import { ctaOutlineCss, designCss, headSnippet, linksCss, warningCss } from '../design-css.js';
import { pageThemeInlineTag } from '../page-theme-script.js';
import { escapeHtml } from './sanitize.js';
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

/** The first row of a public page: the FESTIE name at the left and, with `appUrl`, the quiet "Open in app" pill at the right. */
export function headRowHtml(appUrl?: string) {
  const openInApp = appUrl ? `<a class="ds-cta ds-cta-quiet ds-open-app" href="${escapeHtml(appUrl)}">Open in app</a>` : '';
  return `<header class="ds-head">${brandLinkHtml('name')}${openInApp}</header>`;
}

/** Goes after `designCss` and `brandCss`. A page with the pill also needs `ctaQuietCss`. A computer has no app to open, so the pill hides there. */
export const headRowCss = `.ds-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; column-gap: 12px; min-height: 60px; }
.ds-head .ds-lockup { min-height: 44px; }
.ds-head svg.ds-brand-name { width: 5.915rem; max-width: none; margin-inline: -0.3125rem; }
@media (min-width: 1024px) { .ds-head { min-height: 72px; } .ds-head svg.ds-brand-name { width: 6.625rem; } }
@media (hover: hover) and (pointer: fine) { .ds-head .ds-open-app { display: none; } }`;

/** The last row of a public page, in the one order of the web app. The page needs `linksCss`. */
export const LEGAL_LINKS_HTML = `<nav class="ds-links" aria-label="Legal and help"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="/support.html">Support</a><a href="/dmca.html">DMCA</a><a href="/security-whitepaper.html">Security</a></nav>`;

type MessageButton = {
  label: string;
  /** An empty string loads the same address again. */
  href: string;
};

type MessagePageArgs = {
  /** The one answer, as the h1. This and every other text here is plain text; the page escapes it. */
  title: string;
  line: string;
  /** The one filled button: a link, or with `action` a form that posts to that address. */
  button: MessageButton | { label: string; action: string };
  /** The outline button. */
  second?: MessageButton;
  /** A small line under the buttons. A support address in it becomes a mail link. */
  help?: string;
  /** Leave it out when the failure is ours, and for a question. */
  picture?: PictureName;
  /** The browser tab, when it says something else than the title. */
  pageTitle?: string;
  /** More tags for the head. */
  extraHead?: string;
};

const MESSAGE_CSS = `body { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; padding: 0 max(16px, calc(50% - 22rem)) 16px; }
main { flex: 1 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px 8px; text-align: center; }
.ds-picture { margin-bottom: 8px; }
h1 { max-width: 100%; margin: 0; font-size: min(2rem, 41.6px); line-height: 1.15; letter-spacing: 0; overflow-wrap: anywhere; }
p { max-width: min(100%, 32ch); margin: 0; color: var(--ds-text-secondary); line-height: 1.45; overflow-wrap: anywhere; }
.actions { display: grid; gap: 8px; max-width: 100%; margin-top: 8px; }
.actions form { display: contents; }
.help { margin-top: 16px; font-size: 0.875rem; }
.help a { padding-block: 0.75rem; color: var(--ds-text); text-decoration-color: var(--ds-accent); text-underline-offset: 3px; }
.help a:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 2px; }
footer { padding-top: 32px; }
@media (min-width: 700px) { body { padding-inline: max(24px,calc(50% - 22rem)); } .actions { grid-auto-flow: column; grid-auto-columns: minmax(0, auto); } }`;

const linkSupport = (html: string) => html.replace('support@festie.us', '<a href="mailto:support@festie.us">$&</a>');

/** A whole page that says one thing: the name, a picture or none, the title, one line, one or two buttons and the legal row. */
export function messagePage({ title, line, button, second, help, picture, pageTitle = title, extraHead = '' }: MessagePageArgs) {
  const css = [designCss, ctaOutlineCss, linksCss, brandCss, headRowCss, pictureCss, MESSAGE_CSS];
  if (picture && pictureAccent(picture) === 'amber') css.push(warningCss);
  const main =
    'action' in button
      ? `<form method="post" action="${escapeHtml(button.action)}"><button class="ds-cta" type="submit">${escapeHtml(button.label)}</button></form>`
      : `<a class="ds-cta" href="${escapeHtml(button.href)}">${escapeHtml(button.label)}</a>`;
  return `<!DOCTYPE html>
<html lang="en">
${pageHead({ title: escapeHtml(pageTitle), css: css.join('\n'), extra: `<meta name="robots" content="noindex">${extraHead && `\n  ${extraHead}`}` })}
<body>
  ${headRowHtml()}
  <main>${picture ? `\n    ${pictureHtml(picture)}` : ''}
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(line)}</p>
    <div class="actions">${main}${second ? `<a class="ds-cta ds-cta-outline" href="${escapeHtml(second.href)}">${escapeHtml(second.label)}</a>` : ''}</div>${help ? `\n    <p class="help">${linkSupport(escapeHtml(help))}</p>` : ''}
  </main>
  <footer>${LEGAL_LINKS_HTML}</footer>
</body>
</html>
`;
}

export function getStageNameById(stages: any, stageId: any) {
  const stage = (stages || []).find((s: any) => s.id === stageId);
  return stage?.name || 'TBD';
}

export function getStageColorById(stages: any, stageId: any) {
  const stage = (stages || []).find((s: any) => s.id === stageId);
  return stage?.color || '#666';
}

// Sanitize CSS color values to prevent style injection
export function sanitizeColor(color: any) {
  if (!color) return '#666';
  // Only allow hex colors
  if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
  return '#666';
}

// `9:30 PM – 10:45 PM`, `9:30 PM` with no end, `Time TBA` with no valid start.
export function shareTimeText(start: any, end: any) {
  if (!CLOCK_TIME_RE.test(String(start || ''))) return 'Time TBA';
  return formatClock12(start) + (CLOCK_TIME_RE.test(String(end || '')) ? ` – ${formatClock12(end)}` : '');
}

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
