// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Public Festival Page ─────────────────────────────────────────────
// Server-rendered /f/<slug> page: the lineup by day in festival time, with
// Open Graph tags for link previews and one button into the web app. It reads
// only the festival record, never user, pick or crew data. Every database value
// is escaped here, inside the renderer, so no caller can forget.

import fs from 'node:fs';

import { checkedDayLabel } from '../packages/shared/src/utils/scheduleFormat';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { shownSetName } from './artist-key.js';
import { brandCss } from './brand-html.js';
import { ctaOutlineCss, ctaQuietCss, designCss, linksCss } from './design-css.js';
import { festivalEndMs } from './festival-archive.js';
import {
  buildEventJsonLd,
  clothCss,
  festivalDates,
  getStageColorById,
  getStageNameById,
  headerCloth,
  headRowCss,
  headRowHtml,
  ISO_DATE_RE,
  LEGAL_LINKS_HTML,
  messagePage,
  pageFrameCss,
  pageHead,
  sanitizeColor,
  scheduleCss,
  scheduleRowHtml,
  shareTimeText,
} from './helpers/public-page.js';
import { escapeHtml } from './helpers/sanitize.js';
import { CLOCK_TIME_RE, plural } from './helpers/share-og-image.js';
import { formatInviteDateRange, inviteCountdown } from './invite-preview.js';
import { coverLineup, lineupEntryName } from './lineup.js';
import { festivalStartMinutes } from './time-zone.js';

/** "Jul 18 – Jul 20, 2026", or null when no day has a date. */
export function festivalDateRange(festival: any): string | null {
  const dates = festivalDates(festival);
  return dates.length > 0 ? formatInviteDateRange(dates[0]!, dates[dates.length - 1]!) : null;
}

/**
 * True once the festival is archived or past its last day. Archived festivals keep their public
 * page as a read-only record (owner decision 2026-12-14); a festival past its last day is treated
 * the same during the archive grace period.
 */
export function festivalEnded(festival: any, now = Date.now()): boolean {
  const endMs = festivalEndMs(festivalDates(festival).at(-1), festival.timeZone);
  return Boolean(festival.archivedAt) || (endMs !== null && now >= endMs);
}

// Built once: a formatter costs far more to construct than to use, and these pages render on every request.
const DAY_HEADING_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const ZONE_NAME_FORMATS = new Map<string, Intl.DateTimeFormat>();

/**
 * "Fri, Jul 18" for a stored calendar date, or '' when it is not `YYYY-MM-DD`. The weekday is dropped
 * when the unescaped day `label` beside it already names it ("Friday", "Fri").
 */
export function dayHeadingDate(date: unknown, label: unknown = ''): string {
  const value = String(date || '');
  if (!ISO_DATE_RE.test(value)) return '';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  const heading = DAY_HEADING_FORMAT.format(parsed);
  const weekday = WEEKDAY_FORMAT.format(parsed);
  const named = new RegExp(`\\b(${weekday}|${weekday.slice(0, 3)})\\b`, 'i').test(String(label || ''));
  return named ? heading.slice(heading.indexOf(' ') + 1) : heading;
}

/** The shown name of a set, with an 'Artist TBA' fallback. Not escaped. */
export function setArtistName(set: any, separator: string | undefined): string {
  if (!set.displayName && !set.artist && !set.artists?.length) return 'Artist TBA';
  return shownSetName(set, separator);
}

/** The sets with their schedule rows, in festival time (06:00 day start), TBA last. All text in a row is escaped. */
export function scheduleRows(festival: any, sets: any[]) {
  return sets
    .map((set) => {
      const timed = CLOCK_TIME_RE.test(String(set.startTime || ''));
      return {
        set,
        minutes: timed ? festivalStartMinutes(set.startTime) : Number.MAX_SAFE_INTEGER,
        row: {
          dateTime: timed ? String(set.startTime) : '',
          timeText: escapeHtml(shareTimeText(set.startTime, set.endTime)),
          artist: escapeHtml(setArtistName(set, festival.b2bSeparator || undefined)),
          // '' when the set has no resolvable stage, so the row omits the stage line instead of repeating 'Stage TBA'.
          stage: (festival.stages || []).some((st: any) => st.id === set.stageId) ? escapeHtml(getStageNameById(festival.stages, set.stageId)) : '',
          stageColor: sanitizeColor(getStageColorById(festival.stages, set.stageId)),
        },
      };
    })
    .sort((a, b) => a.minutes - b.minutes);
}

/** One entry per day in record order. All text is escaped. */
export function buildFestivalPageDays(festival: any) {
  return (festival.days || []).map((day: any, dayIndex: number) => {
    const label = checkedDayLabel(day);
    return {
      label: escapeHtml(label || `Day ${dayIndex + 1}`),
      date: escapeHtml(dayHeadingDate(day?.date, label)),
      sets: scheduleRows(festival, day?.sets || []).map(({ row }) => row),
    };
  });
}

/**
 * The announced acts that no set covers, placed for the page: per day (index matches the days
 * array), the ones with no day or a removed day by tier then billing order, and the cancelled
 * ones. All text is escaped.
 */
export function buildFestivalPageLineup(festival: any) {
  const lineup: any[] = Array.isArray(festival.lineup) ? festival.lineup : [];
  const days: any[] = festival.days || [];
  const separator = festival.b2bSeparator || undefined;
  const cover = coverLineup(lineup, days, separator ?? 'b2b');
  const perDay: string[][] = days.map(() => []);
  const undated: { name: string; tier: number; order: number }[] = [];
  const cancelled: string[] = [];
  lineup.forEach((entry, order) => {
    const placed = cover[entry.id];
    if (!placed) return;
    const name = escapeHtml(lineupEntryName(entry, separator) || 'Unknown');
    if (placed.state === 'cancelled') cancelled.push(name);
    else if (placed.state !== 'announced') return;
    else if (placed.dayIndex >= 0) perDay[placed.dayIndex]!.push(name);
    else undated.push({ name, tier: entry.tier ?? Number.MAX_SAFE_INTEGER, order });
  });
  undated.sort((a, b) => a.tier - b.tier || a.order - b.order);
  return { perDay, undated: undated.map((entry) => entry.name), cancelled };
}

/** "Times are local to the festival (EDT)." Without a zone Intl accepts, the line has no abbreviation. */
export function festivalTimeZoneLine(festival: any): string {
  const plain = 'Times are local to the festival.';
  if (!festival.timeZone) return plain;
  const first = festivalDates(festival)[0];
  const at = first ? new Date(`${first}T12:00:00Z`) : new Date();
  try {
    let format = ZONE_NAME_FORMATS.get(festival.timeZone);
    if (!format) {
      format = new Intl.DateTimeFormat('en-US', { timeZone: festival.timeZone, timeZoneName: 'short' });
      ZONE_NAME_FORMATS.set(festival.timeZone, format);
    }
    const abbr = format
      .formatToParts(at)
      .find((part) => part.type === 'timeZoneName')?.value;
    return abbr ? `Times are local to the festival (${abbr}).` : plain;
  } catch {
    // An unknown zone (RangeError) is bad record data, not a page failure.
    return plain;
  }
}

// What only this page has. The parts it shares with the picks page and the invite come from lib/helpers/public-page.ts.
const PAGE_STYLE = `body { --half: 30rem; }
.fp-jump { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
.fp-day { scroll-margin-top: 16px; }
.fp-soon { margin-top: 24px; }
.fp-soon p, .fp-note, .fp-empty { margin: 8px 0 0; color: var(--ds-text-secondary); }
.fp-note, .fp-empty { font-size: 0.875rem; }
.fp-acts { list-style: none; margin: 4px 0 0; padding: 0; }
.fp-acts li { padding: 10px 0; border-bottom: 1px solid var(--ds-border); overflow-wrap: anywhere; break-inside: avoid; }
.fp-acts li:last-child { border-bottom: 0; }
.fp-acts-many { column-width: 14rem; column-gap: 24px; }
.fp-cancelled li { color: var(--ds-text-secondary); text-decoration: line-through; }
@media (min-width: 700px) {
  .fp-days { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; }
  .fp-wide, .fp-day:only-child { grid-column: 1 / -1; }
}`;

const PAGE_CSS = [designCss, ctaOutlineCss, ctaQuietCss, linksCss, brandCss, headRowCss, pageFrameCss, clothCss, scheduleCss, PAGE_STYLE].join('\n');

// A long list reads in columns, so a festival with a hundred announced acts is not one tall strip.
const MANY_ACTS = 12;

function renderActs(names: string[], className = 'fp-acts') {
  return `<ul class="${className}${names.length > MANY_ACTS ? ' fp-acts-many' : ''}">
        ${names.map((name) => `<li>${name}</li>`).join('\n        ')}
      </ul>`;
}

function renderDay(day: ReturnType<typeof buildFestivalPageDays>[number], acts: string[], archived: boolean, index: number) {
  const heading = `<h2>${day.label}${day.date ? ` <span class="fp-date">${day.date}</span>` : ''}</h2>`;
  // An ended festival gets no promise of times that will never arrive.
  const actsHtml = acts.length > 0 ? `<p class="fp-note">${archived ? 'Stages and times were not recorded.' : 'Stages and times to come.'}</p>\n      ${renderActs(acts)}` : '';
  if (day.sets.length === 0) {
    const empty = `<p class="fp-empty">${archived ? 'No set times were recorded.' : 'Set times to come.'}</p>`;
    return `<section id="day-${index + 1}" class="fp-day${acts.length > MANY_ACTS ? ' fp-wide' : ''}">${heading}${actsHtml || empty}</section>`;
  }
  return `<section id="day-${index + 1}" class="fp-day">${heading}
      <ul class="fp-sets">
        ${day.sets.map((set: any) => scheduleRowHtml(set)).join('\n        ')}
      </ul>${actsHtml ? `\n      ${actsHtml}` : ''}
    </section>`;
}

// Share sources a visitor may carry through the CTA into sign-up counts. Any other value
// falls back to 'festival-page', so a forged link cannot mint new tags in signup_ref_counts.
const FESTIVAL_PAGE_REFS = new Set(['share-festival', 'share-wrap', 'share-picks', 'crew-invite', 'discord']);

/** The incoming ?ref= when it is allow-listed, else `fallback`. */
function festivalPageRef(ref: unknown, fallback = 'festival-page'): string {
  return typeof ref === 'string' && FESTIVAL_PAGE_REFS.has(ref) ? ref : fallback;
}

// A script or link tag's attribute, for the double-quoted markup Vite writes.
const tagAttr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1];
// A same-origin script path. Anything else in the shell is skipped, so the list never names another origin.
const WARM_PATH_RE = /^\/(?!\/)[\w./-]+\.js$/;

/** The SPA first-paint JS in a shell file: the module entry script, then every modulepreload. */
export function parseSpaWarmList(indexHtml: string): string[] {
  const hrefs: string[] = [];
  for (const [tag, name] of indexHtml.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const isEntry = name!.toLowerCase() === 'script' && tagAttr(tag, 'type') === 'module';
    const isPreload = name!.toLowerCase() === 'link' && tagAttr(tag, 'rel') === 'modulepreload';
    const href = tagAttr(tag, isEntry ? 'src' : 'href');
    if ((isEntry || isPreload) && href && WARM_PATH_RE.test(href) && !hrefs.includes(href)) hrefs.push(href);
  }
  return hrefs;
}

const warmListCache = new Map<string, { mtimeMs: number; hrefs: string[] }>();

/**
 * The warm list of the SPA shell at `spaIndex`. The cache is keyed on the file's mtime, so a dist
 * swap without a restart never serves a stale list. An unreadable shell gives [], and the page then
 * has no warm script.
 */
export function spaWarmList(spaIndex: string): string[] {
  try {
    const { mtimeMs } = fs.statSync(spaIndex);
    const cached = warmListCache.get(spaIndex);
    if (cached?.mtimeMs === mtimeMs) return cached.hrefs;
    const hrefs = parseSpaWarmList(fs.readFileSync(spaIndex, 'utf8'));
    warmListCache.set(spaIndex, { mtimeMs, hrefs });
    return hrefs;
  } catch {
    // No shell on disk (partial build or a test config): the page works without the warm-up.
    return [];
  }
}

export function renderFestivalPage({
  festival,
  origin,
  slug,
  ref,
  now = Date.now(),
  warm = [],
}: {
  festival: any;
  origin: string;
  slug: string;
  ref?: unknown;
  now?: number;
  /** SPA first-paint script paths from spaWarmList; public/page-warm.js preloads them once the page is idle. */
  warm?: string[];
}) {
  const name = String(festival.name || '');
  const location = String(festival.location || '');
  const dateRange = festivalDateRange(festival);
  const pageUrl = `${origin}/f/${slug}`;
  const ogUrl = `${pageUrl}/og.png`;
  // In-page links stay relative so they keep the origin the visitor is on (and its session); the tags carry the public origin.
  const appUrl = `/?festival=${encodeURIComponent(festival.id)}&ref=${festivalPageRef(ref)}`;
  // The Smart App Banner and this link send /f/ to the app; keep them in step with the AASA /f/* claim in routes/deep-links.ts.
  const openInAppUrl = `festie://f/${encodeURIComponent(slug)}`;
  // Keeps a share tag so the follow sign-up credits the share; untagged visitors count as festival-page-follow.
  const followUrl = `/?festival=${encodeURIComponent(festival.id)}&ref=${festivalPageRef(ref, 'festival-page-follow')}`;
  const hasSets = (festival.days || []).some((day: any) => (day?.sets || []).length > 0);
  const stageCount = ((festival.stages || []) as any[]).length;
  const setCount = (festival.days || []).reduce((n: number, day: any) => n + (day?.sets || []).length, 0);
  const ogAlt = [name, dateRange, setCount > 0 && plural(setCount, 'set'), stageCount > 0 && plural(stageCount, 'stage')]
    .filter(Boolean)
    .join(', ');
  const archived = festivalEnded(festival, now);
  const description = archived
    ? `The lineup for ${name}${dateRange ? ` · ${dateRange}` : ''}${location ? ` · ${location}` : ''}, kept as a record.`
    : `${hasSets ? 'Lineup and set times' : 'Lineup'} for ${name}${dateRange ? ` · ${dateRange}` : ''}${location ? ` · ${location}` : ''}. Plan your days with Festie.`;
  const pageTitle = archived ? `${name} lineup` : `${name} lineup and set times`;
  const placeLine = [dateRange, location].filter(Boolean).join(' · ');
  const dates = festivalDates(festival);
  const countdown = inviteCountdown(dates[0] ?? null, dates.at(-1) ?? null, new Date(now), festival.timeZone || null);
  const hasTimes = (festival.days || []).some((day: any) => (day?.sets || []).some((set: any) => CLOCK_TIME_RE.test(String(set.startTime || ''))));
  // Without one time in the lineup, nobody needs to know the time zone.
  const zoneLine = hasTimes ? festivalTimeZoneLine(festival) : '';
  // Without a time zone the countdown and `festivalEnded` can end the last night at different hours: `festivalEnded` decides.
  const fact = archived
    ? 'This festival has ended. The lineup stays here as a record.'
    : [countdown && countdown !== 'Ended' && (zoneLine ? `${countdown}.` : countdown), zoneLine].filter(Boolean).join(' ');
  const days = buildFestivalPageDays(festival);
  const lineup = buildFestivalPageLineup(festival);
  const announcedHtml = lineup.undated.length
    ? `<section class="fp-day${lineup.undated.length > MANY_ACTS ? ' fp-wide' : ''}">
      <h2>Announced lineup</h2>
      <p class="fp-note">${archived ? 'Days and times were not recorded.' : 'Days and times to come.'}</p>
      ${renderActs(lineup.undated)}
    </section>`
    : '';
  const cancelledHtml = lineup.cancelled.length
    ? `<section class="fp-day">
      <h2>Cancelled</h2>
      ${renderActs(lineup.cancelled, 'fp-acts fp-cancelled')}
    </section>`
    : '';
  // Dates alone are no lineup: a list of days that each say "Set times to come." would hide that.
  const isOut = hasSets || Boolean(announcedHtml || cancelledHtml) || lineup.perDay.some((acts) => acts.length > 0);
  const alertsHint = `<p class="ds-hint">Alerts need a free account. Planning doesn't.</p>`;
  const button = (label: string, href: string, second = false) => `<a class="ds-cta${second ? ' ds-cta-outline' : ''}" href="${escapeHtml(href)}">${label}</a>`;
  const actions = archived
    ? `<div class="ds-acts">${button('Open Festie', appUrl)}</div>`
    : isOut
      ? `<div class="ds-acts">${button('Plan your days', appUrl)}${button('Get alerts', followUrl, true)}</div>\n    ${alertsHint}`
      : `<div class="ds-acts">${button('Get alerts', followUrl)}${button('Open Festie', appUrl, true)}</div>\n    ${alertsHint}`;
  // A long lineup is one tall page, so two or more days get links that jump to each day.
  const jumpHtml =
    days.length > 1
      ? `<nav class="fp-jump" aria-label="Jump to a day">${days.map((day: any, index: number) => `<a class="ds-cta ds-cta-quiet" href="#day-${index + 1}">${day.label}</a>`).join('')}</nav>\n    `
      : '';
  const sections = [...days.map((day: any, index: number) => renderDay(day, lineup.perDay[index] ?? [], archived, index)), announcedHtml, cancelledHtml].filter(Boolean);
  const lineupHtml = isOut
    ? `${jumpHtml}<div class="fp-days" id="lineup">
    ${sections.join('\n    ')}
    </div>`
    : `<section class="fp-soon">${archived ? '<h2>No lineup was recorded for this festival.</h2>' : "<h2>The lineup isn't out yet.</h2><p>Get alerts and we tell you when it is.</p>"}</section>`;

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({
    title: escapeHtml(pageTitle),
    css: PAGE_CSS,
    extra: `<meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="noindex">
  <meta property="og:site_name" content="Festie">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(pageUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${escapeHtml(ogUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(ogAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${escapeHtml(ogUrl)}">
  <meta name="apple-itunes-app" content="app-id=6776245156, app-argument=${escapeHtml(pageUrl)}">
  <link rel="canonical" href="${escapeHtml(pageUrl)}">
  <script type="application/ld+json">${buildEventJsonLd(festival, { shareUrl: pageUrl, ogUrl, description })}</script>`,
  })}
<body>
  ${headRowHtml(openInAppUrl)}
  <main>
    ${headerCloth({ title: escapeHtml(name), under: [escapeHtml(placeLine)], colour: posterBand(name).colour })}
    ${fact && `<p class="ds-fact">${escapeHtml(fact)}</p>\n    `}${actions}
    ${lineupHtml}
  </main>
  <footer><p class="ds-hint">${escapeHtml(`Unofficial guide. Festie is a planning app. It isn't run by or connected to ${name}.${archived ? '' : ' Times can change, so check the official schedule too.'}`)}</p>${LEGAL_LINKS_HTML}</footer>${warm.length ? `\n  <script defer src="/page-warm.js" data-warm="${escapeHtml(warm.join(' '))}"></script>` : ''}
</body>
</html>`;
}

/** The one 404 page for drafts, deleted festivals and unknown slugs, so a 404 reveals nothing. */
export function renderFestivalNotFoundPage(_origin: string) {
  return messagePage({
    title: 'Festival not found',
    line: 'It may not be out yet, or the link may be wrong.',
    button: { label: 'Open Festie', href: '/' },
    picture: 'notFound',
  });
}

/** The 500 page: the link may be fine, so it says to try again and offers a retry link to the same page. */
export function renderFestivalErrorPage(slug: string) {
  return messagePage({
    title: "We couldn't load this festival",
    line: 'Try again in a moment.',
    button: { label: 'Try again', href: `/f/${encodeURIComponent(slug)}` },
    help: 'If it keeps happening, email support@festie.us.',
  });
}
