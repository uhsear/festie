// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Public Festival Page ─────────────────────────────────────────────
// Server-rendered /f/<slug> page: the lineup by day in festival time, with
// Open Graph tags for link previews and one button into the web app. It reads
// only the festival record, never user, pick or crew data. Every database value
// is escaped here, inside the renderer, so no caller can forget.

import fs from 'node:fs';

import { checkedDayLabel } from '../packages/shared/src/utils/scheduleFormat';
import { shownSetName } from './artist-key.js';
import { brandCss, brandLinkHtml, pictureHtml, pictureStartCss } from './brand-html.js';
import { designCss } from './design-css.js';
import { festivalEndMs } from './festival-archive.js';
import {
  buildEventJsonLd,
  festivalDates,
  getStageColorById,
  getStageNameById,
  ISO_DATE_RE,
  pageHead,
  sanitizeColor,
  shareTimeText,
} from './helpers/public-page.js';
import { escapeHtml } from './helpers/sanitize.js';
import { CLOCK_TIME_RE, plural } from './helpers/share-og-image.js';
import { formatInviteDateRange } from './invite-preview.js';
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

/** One entry per day in record order; sets in festival time (06:00 day start), TBA last. All text is escaped. */
export function buildFestivalPageDays(festival: any) {
  return (festival.days || []).map((day: any, dayIndex: number) => {
    const sets = (day?.sets || [])
      .map((set: any) => {
        const timed = CLOCK_TIME_RE.test(String(set.startTime || ''));
        return {
          minutes: timed ? festivalStartMinutes(set.startTime) : Number.MAX_SAFE_INTEGER,
          dateTime: timed ? String(set.startTime) : '',
          timeText: escapeHtml(shareTimeText(set.startTime, set.endTime)),
          artist: escapeHtml(setArtistName(set, festival.b2bSeparator || undefined)),
          // '' when the set has no resolvable stage, so renderDay omits the stage line instead of repeating 'TBD'.
          stage: (festival.stages || []).some((st: any) => st.id === set.stageId) ? escapeHtml(getStageNameById(festival.stages, set.stageId)) : '',
          stageColor: sanitizeColor(getStageColorById(festival.stages, set.stageId)),
        };
      })
      .sort((a: any, b: any) => a.minutes - b.minutes)
      .map(({ minutes: _minutes, ...row }: any) => row);
    const label = checkedDayLabel(day);
    return {
      label: escapeHtml(label || `Day ${dayIndex + 1}`),
      date: escapeHtml(dayHeadingDate(day?.date, label)),
      sets,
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

// Shared with the invite pages, which strangers reach the same way.
export const LEGAL_NAV_CSS = `    .fp-legal { margin-top: 0.5rem; display: flex; flex-wrap: wrap; column-gap: 1rem; }
    .fp-link { display: inline-flex; align-items: center; min-height: 2.75rem; color: var(--ds-text); font-weight: 600; font-size: 0.875rem; text-decoration: underline; text-underline-offset: 0.25em; }`;

// Page-specific rules only: colours, fonts and the CTA come from lib/design-css.ts, the lockup from lib/brand-html.ts.
// @media print: paper is white, so it drops the theme colours and prints the lineup open where the browser supports it.
// The last @media (min-width: 900px): the lineup is open by default and phones can collapse it with "Full lineup"; wide
// screens drop the toggle and keep it open where the browser supports this; other browsers keep the toggle.
const PAGE_STYLE = `
    h1, h2, p, ul { margin: 0; }
    ul { padding: 0; }
    body { min-height: 100vh; }
    .fp-container { max-width: 75rem; margin: 0 auto; padding: 1.25rem 1rem 2rem; }
    .fp-header { max-width: 40rem; padding: 1rem 0 1.5rem; }
    .fp-header .ds-lockup, .fp-error .ds-lockup { margin-bottom: 1.5rem; }
    h1 { font-size: clamp(2rem, 7vw, 3rem); line-height: 1.05; overflow-wrap: anywhere; }
    .fp-line { font-size: 1rem; color: var(--ds-text-secondary); margin-top: 0.5rem; }
    .fp-header .ds-cta { margin-top: 1.25rem; }
    .fp-hint { font-size: 0.875rem; color: var(--ds-text-secondary); margin-top: 0.5rem; }
    .fp-ended { font-size: 1rem; font-weight: 600; color: var(--ds-text); margin: 1rem 0; }
    .fp-section { margin-bottom: 1.5rem; }
    h2 { font-size: 1.125rem; line-height: 1.3; margin-bottom: 0.75rem; }
    .fp-date { font-weight: 500; color: var(--ds-text-secondary); font-size: 0.875rem; margin-left: 0.5rem; }
    .fp-jump { display: flex; flex-wrap: wrap; column-gap: 1rem; margin-bottom: 0.5rem; }
    .fp-day { scroll-margin-top: 1rem; }
    .fp-stages { list-style: none; display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .fp-stages li { display: inline-flex; align-items: center; gap: 0.5rem; max-width: 100%; min-width: 0; overflow-wrap: anywhere; padding: 0.375rem 0.75rem; border: 1px solid var(--ds-border); border-radius: 999px; background: var(--ds-card); font-size: 0.875rem; }
    .fp-dot { width: 0.625rem; height: 0.625rem; border-radius: 50%; flex: none; }
    .fp-full > summary { display: flex; align-items: center; justify-content: space-between; min-height: 2.75rem; padding: 0 1rem; margin-bottom: 1rem; border: 1px solid var(--ds-border); border-radius: 0.75rem; background: var(--ds-card); font-weight: 600; cursor: pointer; list-style: none; }
    .fp-full > summary::-webkit-details-marker { display: none; }
    .fp-full > summary::after { content: "+"; content: "+" / ""; }
    .fp-full[open] > summary::after { content: "\\2212"; content: "\\2212" / ""; }
    .fp-days { display: grid; gap: 1rem; }
    .fp-day { margin: 0; padding: 1rem; border: 1px solid var(--ds-border); border-radius: 0.75rem; background: var(--ds-card); }
    .fp-sets { list-style: none; }
    /* The act drops under its time when large text leaves no room beside it. */
    .fp-set { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; padding: 0.625rem 0; border-top: 1px solid var(--ds-border); }
    .fp-set-time { min-width: 6.5rem; }
    .fp-set-time + div { flex: 1 1 6rem; min-width: 0; overflow-wrap: anywhere; }
    .fp-set:first-child { border-top: 0; }
    .fp-set-time { font-size: 0.8125rem; color: var(--ds-text-secondary); font-weight: 500; padding-top: 0.125rem; }
    .fp-set-artist { font-size: 1rem; font-weight: 600; overflow-wrap: anywhere; }
    .fp-set-stage { display: flex; align-items: center; gap: 0.375rem; font-size: 0.8125rem; color: var(--ds-text-secondary); }
    .fp-empty { color: var(--ds-text-secondary); font-size: 0.875rem; }
    .fp-note { color: var(--ds-text-secondary); font-size: 0.875rem; margin: 0.5rem 0 0.25rem; }
    .fp-acts { list-style: none; font-size: 1rem; font-weight: 600; }
    .fp-acts li { overflow-wrap: anywhere; padding-block: 0.125rem; break-inside: avoid; }
    .fp-acts-many { column-width: 14rem; column-gap: 1.5rem; }
    .fp-cancelled li { color: var(--ds-text-secondary); font-weight: 400; text-decoration: line-through; }
    .fp-footer { max-width: 40rem; font-size: 0.8125rem; color: var(--ds-text-secondary); padding-block: 1.5rem; border-top: 1px solid var(--ds-border); }
${LEGAL_NAV_CSS}
    .fp-error { padding-block: 3rem; max-width: 40rem; }
    .fp-error main { padding-bottom: 3rem; }
    .fp-error p { font-size: 0.875rem; color: var(--ds-text-secondary); margin: 0.75rem 0 1.5rem; }
    .fp-error p .fp-link { display: inline; padding: 0.75rem 0; margin: -0.75rem 0; }
    /* A computer has no app to open, so the link would do nothing there. */
    @media (hover: hover) and (pointer: fine) {
      .fp-app { display: none; }
    }
    @media (min-width: 900px) {
      .fp-container { padding: 2rem 2rem 3rem; }
      .fp-days { grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr)); align-items: start; }
      .fp-days .fp-section { margin-bottom: 0; }
      .fp-days .fp-wide { grid-column: 1 / -1; }
    }
    @media print {
      :root, :root[data-theme] { --ds-bg: #fff; --ds-card: #fff; --ds-text: #000; --ds-text-secondary: #222; --ds-text-muted: #333; --ds-accent: #000; --ds-accent-ink: #fff; --ds-border: #999; }
      @supports selector(::details-content) {
        .fp-full > summary { display: none; }
        .fp-full::details-content { content-visibility: visible; display: block; }
      }
    }
    @media (min-width: 900px) {
      @supports selector(::details-content) {
        .fp-full > summary { display: none; }
        .fp-full::details-content { content-visibility: visible; display: block; }
      }
    }`;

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
    return `<section id="day-${index + 1}" class="fp-section fp-day${acts.length > MANY_ACTS ? ' fp-wide' : ''}">${heading}${actsHtml || empty}</section>`;
  }
  const rows = day.sets
    .map(
      (set: any) =>
        `<li class="fp-set"><time class="fp-set-time"${set.dateTime ? ` datetime="${set.dateTime}"` : ''}>${set.timeText}</time><div><div class="fp-set-artist">${set.artist}</div>${set.stage ? `<div class="fp-set-stage"><span class="fp-dot" style="background: ${set.stageColor}" aria-hidden="true"></span>${set.stage}</div>` : ''}</div></li>`,
    )
    .join('\n        ');
  return `<section id="day-${index + 1}" class="fp-section fp-day">${heading}
      <ul class="fp-sets">
        ${rows}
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
  const days = buildFestivalPageDays(festival);
  const stages = (festival.stages || []) as any[];
  const stagesHtml = stages.length
    ? `<section class="fp-section">
      <h2>Stages</h2>
      <ul class="fp-stages">
        ${stages.map((stage) => `<li><span class="fp-dot" style="background: ${sanitizeColor(stage?.color)}" aria-hidden="true"></span><span>${escapeHtml(stage?.name || 'Stage TBA')}</span></li>`).join('\n        ')}
      </ul>
    </section>`
    : '';
  const lineup = buildFestivalPageLineup(festival);
  const announcedHtml = lineup.undated.length
    ? `<section class="fp-section fp-day${lineup.undated.length > MANY_ACTS ? ' fp-wide' : ''}">
      <h2>Announced lineup</h2>
      <p class="fp-note">${archived ? 'Days and times were not recorded.' : 'Days and times to come.'}</p>
      ${renderActs(lineup.undated)}
    </section>`
    : '';
  const cancelledHtml = lineup.cancelled.length
    ? `<section class="fp-section fp-day">
      <h2>Cancelled</h2>
      ${renderActs(lineup.cancelled, 'fp-acts fp-cancelled')}
    </section>`
    : '';
  const dayCards = [...days.map((day: any, index: number) => renderDay(day, lineup.perDay[index] ?? [], archived, index)), announcedHtml, cancelledHtml].filter(Boolean);
  // A long lineup is one tall page, so two or more days get links that jump to each day.
  const jumpHtml =
    days.length > 1
      ? `<nav class="fp-jump" aria-label="Jump to a day">${days.map((day: any, index: number) => `<a class="fp-link" href="#day-${index + 1}">${day.label}</a>`).join('')}</nav>\n    `
      : '';
  // Always open: the lineup is the page's content, and closed details hide it from phones and crawlers.
  const daysHtml = dayCards.length
    ? `<details class="fp-full" id="lineup" open><summary>Full lineup</summary><div class="fp-days">
    ${dayCards.join('\n    ')}
    </div></details>`
    : `<section class="fp-section"><p class="fp-empty">${archived ? 'No lineup was recorded for this festival.' : "The lineup isn't out yet."}</p></section>`;

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({
    title: escapeHtml(pageTitle),
    css: `${designCss}\n${brandCss}\n${PAGE_STYLE}`,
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
  <div class="fp-container">
    <header class="fp-header">
      ${brandLinkHtml('name', '/')}
      <h1>${escapeHtml(name)}</h1>
${placeLine ? `      <p class="fp-line">${escapeHtml(placeLine)}</p>\n` : ''}${
  archived
    ? `      <p class="fp-ended">This festival has ended. The lineup stays here as a record.</p>
      <a class="ds-cta" href="${escapeHtml(appUrl)}">See it in Festie</a>
      <p class="fp-hint fp-app"><a class="fp-link" href="${escapeHtml(openInAppUrl)}">Open in app</a></p>
`
    : `      <a class="ds-cta" href="${escapeHtml(appUrl)}">Plan your days in Festie</a>
      <p class="fp-hint">Pick sets, see clashes and plan with your crew. You can start without an account.</p>
      <p class="fp-hint"><a class="fp-link" href="${escapeHtml(followUrl)}">Get alerts (free account)</a></p>
      <p class="fp-hint fp-app"><a class="fp-link" href="${escapeHtml(openInAppUrl)}">Open in app</a></p>
`}      <p class="fp-hint">${escapeHtml(festivalTimeZoneLine(festival))}</p>
    </header>
    <main>
    ${stagesHtml}
    ${jumpHtml}${daysHtml}
    </main>
    <footer class="fp-footer">${escapeHtml(`Unofficial guide. Festie is a planning app. It isn't run by or connected to ${name}.${archived ? '' : ' Times can change, so check the official schedule too.'}`)}${LEGAL_NAV_HTML}</footer>
  </div>${warm.length ? `\n  <script defer src="/page-warm.js" data-warm="${escapeHtml(warm.join(' '))}"></script>` : ''}
</body>
</html>`;
}

// Shared by the festival page and its 404 and 500 pages, which strangers reach from a shared link.
export const LEGAL_NAV_HTML = `<nav class="fp-legal" aria-label="Legal and help"><a class="fp-link" href="/privacy.html">Privacy</a><a class="fp-link" href="/terms.html">Terms</a><a class="fp-link" href="/support.html">Support</a></nav>`;

/** `messageHtml` is an HTML-safe fragment: callers escape any text in it. */
function renderFestivalMessagePage(title: string, messageHtml: string, linkHref: string, linkLabel: string, deadLink = false) {
  return `<!DOCTYPE html>
<html lang="en">
${pageHead({ title: escapeHtml(title), css: `${designCss}\n${brandCss}\n${PAGE_STYLE}${deadLink ? `\n${pictureStartCss}\n.fp-error .ds-picture { margin-block: 1rem; }` : ''}`, extra: '<meta name="robots" content="noindex">' })}
<body>
  <div class="fp-container fp-error">
    <main>
      ${brandLinkHtml('name', '/')}${deadLink ? `\n      ${pictureHtml('notFound')}` : ''}
      <h1>${escapeHtml(title)}</h1>
      <p>${messageHtml}</p>
      <a class="ds-cta" href="${escapeHtml(linkHref)}">${escapeHtml(linkLabel)}</a>
    </main>
    <footer class="fp-footer">${LEGAL_NAV_HTML}</footer>
  </div>
</body>
</html>`;
}

/** The one 404 page for drafts, deleted festivals and unknown slugs, so a 404 reveals nothing. */
export function renderFestivalNotFoundPage(_origin: string) {
  return renderFestivalMessagePage('Festival not found', escapeHtml("We couldn't find this festival. It may not be published yet, or the link may be wrong."), '/', 'Open Festie', true);
}

/** The 500 page: the link may be fine, so it says to try again and offers a retry link to the same page. */
export function renderFestivalErrorPage(slug: string) {
  return renderFestivalMessagePage("We couldn't load this festival", 'Try again in a moment. If it keeps happening, email <a class="fp-link" href="mailto:support@festie.us">support@festie.us</a>.', `/f/${encodeURIComponent(slug)}`, 'Try again');
}
