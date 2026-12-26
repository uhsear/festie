// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Shareable Pick Links — Public read-only profile view
 *
 * GET /s/:shareId — Renders an HTML page showing a user's picks for a festival.
 * No auth required. Profile must exist and have a non-null userId.
 *
 * The share id is the profile's revocable share_token (POST /account/share-link).
 * Legacy profile-id links no longer resolve (T57). Pages are `private, no-cache`
 * so a reset (POST /account/sharing/reset) takes effect at once, even behind the CDN.
 *
 * GET /s/:shareId/og.png and /s/u/:username/og.png render the link-preview
 * image; GET /s/:shareId/json and /s/u/:username/json feed the compare page.
 */

import sharp from 'sharp';
import type { Request, Response } from 'express';
import type { RouteDeps } from '../lib/types';

import { PRIORITY_LABEL, PRIORITY_LABELS } from '../packages/shared/src/constants/config';
import { colors } from '../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../packages/shared/src/tokens/colorsDaylight';
import type { Priority } from '../packages/shared/src/types/domain';
import { checkedDayLabel } from '../packages/shared/src/utils/scheduleFormat';
import { brandCss, iconCss, iconHtml } from '../lib/brand-html.js';
import { ctaOutlineCss, ctaQuietCss, designCss, linksCss } from '../lib/design-css.js';
import { dayHeadingDate, festivalDateRange, festivalEnded, scheduleRows } from '../lib/festival-page.js';
import { escapeHtml } from '../lib/helpers/sanitize.js';
import { PAGE_THEME_CSP_HASH } from '../lib/page-theme-script.js';
import { SUPPORT_INBOX } from '../lib/moderation-email.js';
import {
  buildEventJsonLd,
  clothCss,
  datesBeside,
  faceCss,
  headerCloth,
  headRowCss,
  headRowHtml,
  LEGAL_LINKS_HTML,
  messagePage,
  pageFrameCss,
  pageHead,
  scheduleCss,
  scheduleRowHtml,
} from '../lib/helpers/public-page.js';
import { validateUsername } from '../lib/helpers/validation.js';
import { buildShareOgSvg, pickOgArtists, plural } from '../lib/helpers/share-og-image.js';

export default function createShareRoutes(deps: RouteDeps) {
  const {
    express, log, config,
    stores, getFestivalById, getUserById,
    buildAvatarUrl, rateLimit,
    sendSuccess, sendError, ErrorCodes,
  } = deps;

  const router = express.Router();

  // Envelope exception (see lib/response.ts): the HTML pages (/u/:username, /:profileId) and
  // the og.png handlers serve browsers and link-preview crawlers, so they send their own bodies,
  // not sendSuccess. The two /json routes are API routes and do use sendSuccess.
  function sendShareError(res: Response, status: any, title: any, message: any, deadLink = status < 500) {
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', SHARE_CSP);
    return res.send(renderShareErrorPage(title, message, config.PUBLIC_ORIGIN || '/', deadLink, status >= 500));
  }

  // Express already URL-decodes the param. Accepts what validateUsername accepts
  // (single spaces between words), lowercased. Null when invalid.
  function vanityUsername(raw: unknown) {
    const username = String(raw || '').trim().toLowerCase();
    return validateUsername(username) ? username : null;
  }

  // The profile a public user's page shows (see newestProfile). Private users answer exactly like a
  // nonexistent one ('no-user'), so no response reveals the account.
  async function findVanityProfile(username: string): Promise<{ profileId?: string; missing?: 'no-user' | 'no-profile' }> {
    // Look up user by username (case-insensitive, targeted query)
    const user = await stores.users.getByUsername(username);
    if (!user || !user.publicSchedule) return { missing: 'no-user' };
    const newest = await stores.shareLinks.newestProfile(user.id);
    return newest ? { profileId: newest.profileId } : { missing: 'no-profile' };
  }

  // GET /u/:username/og.png and /:shareId/og.png — link-preview image. Same
  // lookups as the page, so a reset link also stops its image.
  router.get('/u/:username/og.png', rateLimit(30, 'share-og'), async (req: Request, res: Response) => {
    try {
      const username = vanityUsername(req.params.username);
      if (!username) return res.status(400).end();
      const found = await findVanityProfile(username);
      if (!found.profileId) return res.status(404).end();
      return await sendShareOg(res, found.profileId);
    } catch (error) {
      log.error('share og render failed', { error: (error as NodeJS.ErrnoException).message, username: req.params.username });
      return res.status(500).end();
    }
  });

  router.get('/:shareId/og.png', rateLimit(30, 'share-og'), async (req: Request, res: Response) => {
    try {
      const shareId = String(req.params.shareId || '').trim();
      if (!isValidShareId(shareId)) return res.status(400).end();
      const profileId = await stores.shareLinks.findProfileId(shareId);
      if (!profileId) return res.status(404).end();
      return await sendShareOg(res, profileId);
    } catch (error) {
      log.error('share og render failed', { error: (error as NodeJS.ErrnoException).message, shareId: req.params.shareId });
      return res.status(500).end();
    }
  });

  // GET /u/:username/json — JSON mirror of the vanity page, with the same checks.
  router.get('/u/:username/json', rateLimit(30, 'share-json'), async (req: Request, res: Response) => {
    try {
      const username = vanityUsername(req.params.username);
      if (!username) {
        return sendError(res, 400, 'Invalid share link', ErrorCodes.INVALID_INPUT);
      }
      const found = await findVanityProfile(username);
      if (!found.profileId) {
        return sendError(res, 404, 'Schedule not found', ErrorCodes.NOT_FOUND);
      }
      return await sendProfileJson(res, found.profileId);
    } catch (error) {
      log.error('vanity share json error', { error: (error as NodeJS.ErrnoException).message, username: req.params.username });
      return sendError(res, 500, 'Failed to load schedule', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // GET /u/:username — opt-in vanity page. Renders in place: a redirect would
  // leak the revocable token, or break after a reset.
  router.get('/u/:username', rateLimit(30, 'share'), async (req: Request, res: Response) => {
    try {
      const username = vanityUsername(req.params.username);
      if (!username) {
        return sendShareError(res, 400, 'We cannot open that link', 'This share link is not valid.');
      }

      const found = await findVanityProfile(username);
      if (found.missing === 'no-user') {
        return sendShareError(res, 404, 'We cannot find that user', 'No account with this username exists.');
      }
      if (!found.profileId) {
        // The link works, so this page has no dead-link picture.
        return sendShareError(res, 404, 'No schedule yet', 'This user hasn\'t joined a festival yet.', false);
      }
      return await renderProfileShare(req, res, found.profileId, `u/${username}`);
    } catch (error) {
      log.error('vanity share lookup failed', { error: (error as NodeJS.ErrnoException).message, username: req.params.username });
      return sendShareError(res, 500, 'We cannot load this schedule', 'Try again in a moment.');
    }
  });

  function buildShareDays(festival: any, picks: any) {
    const pickedSetIds = new Set(Object.keys(picks));
    return (festival.days || []).map((day: any, dayIndex: any) => {
      const daySets = scheduleRows(festival, (day.sets || []).filter((set: any) => pickedSetIds.has(set.id)))
        .map(({ set, row }) => ({ ...row, priority: picks[set.id] || 'want-to-see' }));
      const label = checkedDayLabel(day);
      return { label: escapeHtml(label || `Day ${dayIndex + 1}`), date: escapeHtml(dayHeadingDate(day.date, label)), sets: daySets };
    }).filter((day: any) => day.sets.length > 0);
  }

  // Only picks whose set still exists count: the page lists those sets, so a removed set must not inflate the totals.
  function buildPickStats(festival: any, picks: any) {
    const setIds = new Set<string>((festival.days || []).flatMap((day: any) => (day.sets || []).map((set: any) => set.id)));
    const kept = Object.entries(picks).filter(([setId]) => setIds.has(setId));
    const values = kept.map(([, priority]) => priority);
    return {
      totalPicks: kept.length,
      mustCount: values.filter((v) => v === 'must').length,
      wantCount: values.filter((v) => v === 'want-to-see').length,
      maybeCount: values.filter((v) => v === 'maybe').length,
    };
  }

  function shareOrigin(req: Request) {
    return config.PUBLIC_ORIGIN || `${req.protocol}://${req.get('host')}`;
  }

  function isValidShareId(id: string) {
    return Boolean(id) && id.length <= 100 && /^[a-zA-Z0-9_-]+$/.test(id);
  }

  const SCHEDULE_NOT_FOUND = 'This schedule may have been removed or the link is incorrect. If someone sent you this link, ask them for a new one.';

  // The shared profile, its festival, its owner and the name to show (not escaped); profile is null when
  // missing or not owned by a user. The owner is looked up only when both the profile and the festival exist.
  async function loadShare(profileId: string) {
    const profile = await stores.profiles.getById(profileId);
    if (!profile || !profile.userId) return { profile: null, festival: null, user: null, username: '' };
    const festival = await getFestivalById(profile.festivalId);
    if (!festival) return { profile, festival: null, user: null, username: '' };
    const user = await getUserById(profile.userId);
    return { profile, festival, user, username: user?.username || profile.name || 'Anonymous' };
  }

  // shareRef is the part after /s/: a share token, or `u/<username>` for the vanity page.
  async function renderProfileShare(req: Request, res: Response, profileId: string, shareRef: string) {
    const { profile, festival, user, username } = await loadShare(profileId);
    if (!profile) {
      return sendShareError(res, 404, 'We cannot find that schedule', SCHEDULE_NOT_FOUND);
    }
    if (!festival) {
      return sendShareError(res, 404, 'We cannot find that festival', 'The festival for this schedule no longer exists.');
    }

    const picks = profile.picks || {};
    const origin = shareOrigin(req);
    const shareUrl = `${origin}/s/${shareRef.split('/').map(encodeURIComponent).join('/')}`;
    const ogUrl = `${shareUrl}/og.png`;
    const stats = buildPickStats(festival, picks);
    const compareUrl = `${origin}/friend-picks?from=${encodeURIComponent(shareRef)}`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Not cacheable by the CDN, so a link reset takes effect at once.
    res.setHeader('Cache-Control', 'private, no-cache');
    // Shared links keep working, but must never be indexed by search engines.
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Content-Security-Policy', SHARE_CSP);
    return res.send(renderSharePage({
      username: escapeHtml(username),
      avatarUrl: escapeHtml(buildAvatarUrl(user) || ''),
      festivalName: escapeHtml(festival.name),
      dates: escapeHtml(datesBeside(String(festival.name), festivalDateRange(festival)) || ''),
      days: buildShareDays(festival, picks),
      ...stats,
      origin: escapeHtml(origin),
      shareUrl: escapeHtml(shareUrl),
      ogUrl: escapeHtml(ogUrl),
      ogAlt: escapeHtml(`${username}'s picks for ${festival.name}`),
      jsonLd: buildEventJsonLd(festival, { shareUrl, ogUrl, description: shareDescription({ ...stats, username, festivalName: festival.name }) }),
      compareUrl: escapeHtml(compareUrl),
      // Nothing can be added once the festival is over or archived.
      addUrl: festivalEnded(festival) ? '' : escapeHtml(`${compareUrl}#add`),
      appUrl: escapeHtml(`festie://friend-picks?from=${encodeURIComponent(shareRef)}`),
      // A viewer outside the crew has no in-app report path; a plain mail link stores nothing.
      reportUrl: escapeHtml(`mailto:${SUPPORT_INBOX}?subject=${encodeURIComponent(`Report a shared page: ${shareUrl}`)}`),
    }));
  }

  async function sendShareOg(res: Response, profileId: string) {
    const { profile, festival, username } = await loadShare(profileId);
    // Crawlers need no HTML error page.
    if (!profile || !festival) return res.status(404).end();

    const picks = profile.picks || {};
    const { totalPicks, mustCount } = buildPickStats(festival, picks);
    const svg = await buildShareOgSvg({
      username,
      festivalName: festival.name,
      artists: pickOgArtists(festival, picks, festival.b2bSeparator || 'b2b'),
      total: totalPicks,
      must: mustCount,
    });
    const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 7 }).toBuffer();

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.send(png);
  }

  async function sendProfileJson(res: Response, profileId: string) {
    const { profile, festival, username } = await loadShare(profileId);
    if (!profile) {
      return sendError(res, 404, 'Schedule not found', ErrorCodes.NOT_FOUND);
    }
    if (!festival) {
      return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
    }

    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('X-Robots-Tag', 'noindex');
    return sendSuccess(res, {
      username,
      festivalName: festival.name,
      festivalId: festival.id,
      picks: profile.picks || {},
      festival: {
        stages: festival.stages,
        days: festival.days,
        b2bSeparator: festival.b2bSeparator ?? null,
      },
    });
  }

  // GET /s/:shareId — public share page (rate limited to prevent scraping)
  router.get('/:profileId', rateLimit(30, 'share'), async (req: Request, res: Response) => {
    try {
      const shareId = String(req.params.profileId || '').trim();
      if (!isValidShareId(shareId)) {
        return sendShareError(res, 400, 'We cannot open that link', 'This share link is not valid.');
      }

      const profileId = await stores.shareLinks.findProfileId(shareId);
      if (!profileId) {
        return sendShareError(res, 404, 'We cannot find that schedule', SCHEDULE_NOT_FOUND);
      }
      return await renderProfileShare(req, res, profileId, shareId);
    } catch (error) {
      log.error('share page error', { error: (error as NodeJS.ErrnoException).message, profileId: req.params.profileId });
      return sendShareError(res, 500, 'We cannot load this schedule', 'Try again in a moment.');
    }
  });

  // JSON API for share data (rate limited to prevent scraping)
  router.get('/:profileId/json', rateLimit(30, 'share-json'), async (req: Request, res: Response) => {
    try {
      const shareId = String(req.params.profileId || '').trim();
      if (!isValidShareId(shareId)) {
        return sendError(res, 400, 'Invalid share link', ErrorCodes.INVALID_INPUT);
      }

      const profileId = await stores.shareLinks.findProfileId(shareId);
      if (!profileId) {
        return sendError(res, 404, 'Schedule not found', ErrorCodes.NOT_FOUND);
      }
      return await sendProfileJson(res, profileId);
    } catch (error) {
      log.error('share json error', { error: (error as NodeJS.ErrnoException).message, profileId: req.params.profileId });
      return sendError(res, 500, 'Failed to load schedule', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}

// ── Helpers ──────────────────────────────────────────────────────────

function shareDescription({ username, festivalName, mustCount, wantCount, maybeCount, totalPicks }: any) {
  if (totalPicks === 0) return `${username} has not picked any sets for ${festivalName} yet.`;
  return `${mustCount} ${PRIORITY_LABELS.must}, ${wantCount} ${PRIORITY_LABELS['want-to-see']}, ${maybeCount} ${PRIORITY_LABELS.maybe} - ${plural(totalPicks, 'total pick')}`;
}

const PRIORITY_KEYS = { must: 'must', 'want-to-see': 'want', maybe: 'maybe' } as const;

/** The colour of a pick priority, as a CSS custom property that follows the page theme. */
function priorityColor(priority: any) {
  return `var(--pr-${PRIORITY_KEYS[priority as keyof typeof PRIORITY_KEYS] ?? 'maybe'})`;
}

const priorityVars = (p: Record<'must' | 'want' | 'maybe', string>) => `--pr-must: ${p.must}; --pr-want: ${p.want}; --pr-maybe: ${p.maybe};`;

/** Priority colours straight from the tokens, in the same four scheme blocks as `designCss`. */
export const sharePriorityCss = `:root { ${priorityVars(colors.priority)} }
@media (prefers-color-scheme: light) { :root { ${priorityVars(colorsDaylight.priority)} } }
:root[data-theme="stage"] { ${priorityVars(colors.priority)} }
:root[data-theme="daylight"] { ${priorityVars(colorsDaylight.priority)} }`;

const SHARE_CSP = `default-src 'none'; script-src 'self' ${PAGE_THEME_CSP_HASH}; style-src 'unsafe-inline'; img-src 'self' https:; font-src 'self'; frame-ancestors 'none'`;

const SHARE_STYLE = `
.share-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-bottom: 16px; }
.share-stat, .share-priority { display: inline-flex; align-items: center; gap: 6px; }
.share-stat { color: var(--ds-text-secondary); }
.share-stat b, .share-priority { color: var(--ds-text); font-weight: 600; }
.share-sign { display: inline-flex; }
.share-stat .ds-icon { width: 1.25rem; height: 1.25rem; }
.share-end { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
.share-empty { margin: 24px 0 16px; }
.share-empty p { margin: 8px 0 0; color: var(--ds-text-secondary); overflow-wrap: anywhere; }`;

const SHARE_CSS = [designCss, ctaOutlineCss, ctaQuietCss, linksCss, faceCss, brandCss, iconCss, headRowCss, pageFrameCss, clothCss, scheduleCss, sharePriorityCss, SHARE_STYLE].join('\n');

/** `failed` is our own failure: the link may be fine, so the page offers the same address again. */
export function renderShareErrorPage(title: string, message: string, origin: string, deadLink = false, failed = false) {
  return messagePage({
    title,
    line: message,
    button: failed ? { label: 'Try again', href: '' } : { label: 'Open Festie', href: origin },
    help: failed ? 'If it keeps happening, email support@festie.us.' : undefined,
    picture: deadLink ? 'notFound' : undefined,
  });
}

export function renderSharePage({ username, avatarUrl, festivalName, dates, days, totalPicks, mustCount, wantCount, maybeCount, origin, shareUrl, ogUrl, ogAlt, jsonLd, compareUrl, addUrl, appUrl, reportUrl }: any) {
  const sign = (priority: Priority) => `<span class="share-sign" style="color: ${priorityColor(priority)}">${iconHtml(PRIORITY_KEYS[priority] ?? 'maybe', true)}</span>`;
  const stat = (count: number, priority: Priority) => `<span class="share-stat">${sign(priority)}<span><b>${count}</b> ${PRIORITY_LABEL[priority]}</span></span>`;
  const rowSign = (priority: Priority) => `<span class="share-priority">${sign(priority)}${PRIORITY_LABEL[priority] || priority}</span>`;
  const dayHtml = days.map((day: any) => `
      <section>
        <h2>${day.label}${day.date ? ` <span class="share-date">${day.date}</span>` : ''}</h2>
        <ul class="fp-sets">
          ${day.sets.map((set: any) => scheduleRowHtml(set, rowSign(set.priority))).join('\n          ')}
        </ul>
      </section>`).join('');
  const ownUrl = `${origin}/?ref=share-picks`;
  const reportLink = reportUrl ? `<a class="ds-cta ds-cta-quiet" href="${reportUrl}">Report this page</a>` : '';
  const facts = `${avatarUrl ? `<img class="ds-face" src="${avatarUrl}" alt="">` : ''}${totalPicks === 0 ? '' : stat(mustCount, 'must') + stat(wantCount, 'want-to-see') + stat(maybeCount, 'maybe')}`;

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({
    title: `${username}'s ${festivalName} picks`,
    css: SHARE_CSS,
    extra: `<meta name="description" content="${totalPicks === 0 ? shareDescription({ username, festivalName, totalPicks }) : `${username}'s picks for ${festivalName} - ${plural(totalPicks, 'set')} selected`}">
  <meta property="og:title" content="${username}'s ${festivalName} picks">
  <meta property="og:description" content="${shareDescription({ username, festivalName, mustCount, wantCount, maybeCount, totalPicks })}">
  <meta property="og:url" content="${shareUrl}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Festie">
  <meta property="og:image" content="${ogUrl}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${ogAlt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${ogUrl}">
  <script type="application/ld+json">${jsonLd}</script>`,
  })}
<body>
  ${headRowHtml(appUrl)}
  <main>
    ${headerCloth({ title: `${username}'s picks`, under: [[festivalName, dates].filter(Boolean).join(' · ')], colour: colors.accent.aqua })}
    ${facts && `<div class="share-stats">${facts}</div>\n    `}${totalPicks === 0
      ? `<div class="share-empty"><h2>No picks yet</h2><p>${username} hasn't saved a set at this festival.</p></div>
    <div class="ds-acts"><a class="ds-cta" href="${ownUrl}">Plan your own days</a></div>
    <div class="share-end">${reportLink}</div>`
      : `<div class="ds-acts"><a class="ds-cta" href="${compareUrl}">Compare picks</a>${addUrl ? `<a class="ds-cta ds-cta-outline" href="${addUrl}">Add to my picks</a>` : ''}</div>
    <div class="fp-days">${dayHtml}
    </div>
    <div class="share-end"><a class="ds-cta ds-cta-quiet" href="${ownUrl}">Plan your own days</a>${reportLink}</div>`}
  </main>
  <footer>${LEGAL_LINKS_HTML}</footer>
</body>
</html>`;
}
