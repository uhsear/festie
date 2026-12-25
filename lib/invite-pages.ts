// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Invite Page Renderers ────────────────────────────────────────────
// Server-rendered /join/:code page. It carries crew-specific Open Graph tags so
// chat apps show a rich preview, and one Join button into the app. Every value
// is escaped here, inside the renderer, so no caller can forget.

import { SIGNS, SIGN_STROKE } from '../packages/shared/src/brand/signs';
import { colors } from '../packages/shared/src/tokens/colors';
import { slugifySeriesInput } from '../packages/shared/src/utils/festivalSeries';
import { posterBand } from '../packages/shared/src/utils/festivalTint';
import { inviteStateLine, inviteStatusMessage } from '../packages/shared/src/utils/invite';
import { brandCss } from './brand-html.js';
import { baseCss, chosenThemeCss, ctaCss, ctaOutlineCss, ctaQuietCss, daylightCss, fontFaceCss, linksCss, stageRootCss } from './design-css.js';
import { addDaysCompact, buildVCalendar } from './helpers/ics-builder.js';
import {
  clothCss, datesBeside, faceCss, headerCloth, headRowCss, headRowHtml, LEGAL_LINKS_HTML, messagePage, pageFrameCss, pageHead,
} from './helpers/public-page.js';
import { escapeHtml } from './helpers/sanitize.js';
import { plural } from './helpers/share-og-image.js';
import { formatInviteDateRange, inviteCountdown, type InvitePreview } from './invite-preview.js';

export const INVITE_ERROR_MESSAGES = {
  expired: inviteStatusMessage('expired', false)!,
  invalid: inviteStatusMessage('invalid', false)!,
  locked: inviteStatusMessage('locked', false)!,
} as const;

const INVITE_FULL_MESSAGE = 'This crew is full. Ask the owner to make room.';

// Lean on purpose: this page opens from a link on weak signal, and a test holds its weight. It loads only the
// Clash Display face (the body falls back to system-ui), carries the browser-bar colours without the icon
// links, and leaves out the shared rules for parts that it does not have.
const UNUSED_RULE = /^(h1, h2|time,|\.ds-lockup svg\.ds-brand-(mark|display))/;
const CLASH_FACE = fontFaceCss.split('\n').filter((face) => face.includes('Clash Display'));
const PAGE_STYLE = `.iv-crew { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 16px; line-height: 1.35; }
.iv-crew p { flex: 1 1 6rem; margin: 0; min-width: 0; overflow-wrap: anywhere; }
.iv-crew p span { display: block; color: var(--ds-text-secondary); }
.iv-faces { display: flex; flex-wrap: wrap; max-width: 100%; }`;
const PAGE_CSS = [
  stageRootCss, daylightCss, chosenThemeCss, ...CLASH_FACE, baseCss, ctaCss, ctaOutlineCss, ctaQuietCss, linksCss, faceCss, brandCss, headRowCss, pageFrameCss, clothCss, PAGE_STYLE,
].join('\n').split('\n').filter((rule) => !UNUSED_RULE.test(rule)).join('\n');

/** Decorative: the words "Save for later" stand beside it. */
const CALENDAR_SIGN = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="${SIGN_STROKE}" stroke-linecap="round" stroke-linejoin="round"><path d="${SIGNS['calendar-plus'].join('')}"/></svg>`;

/** Up to three faces, or two and how many more there are. Only a letter and a colour: no name, no id, no photo. */
function renderFaces(memberCount: number, initials: string[], faceColors: string[]) {
  if (initials.length === 0) return '';
  const shown = initials.slice(0, memberCount > 3 ? 2 : 3);
  const faces = shown.map((initial, i) => `<span class="ds-face"${faceColors[i] ? ` style="background: ${escapeHtml(faceColors[i])}; color: #fff"` : ''}>${escapeHtml(initial)}</span>`);
  if (memberCount > shown.length) faces.push(`<span class="ds-face">+${memberCount - shown.length}</span>`);
  return `<span class="iv-faces" aria-hidden="true">${faces.join('')}</span>`;
}

type InviteJoinPageArgs = Pick<
  InvitePreview,
  'crewName' | 'ownerName' | 'memberCount' | 'spotsLeft' | 'festivalName' | 'startDate' | 'endDate'
> & { inviteCode: string; origin: string; memberInitials?: string[]; memberColors?: string[]; festivalTimeZone?: string | null; now?: Date };

export function renderInviteJoinPage({
  crewName,
  ownerName,
  memberCount,
  spotsLeft,
  festivalName,
  startDate,
  endDate,
  inviteCode,
  origin,
  memberInitials = [],
  memberColors = [],
  festivalTimeZone = null,
  now,
}: InviteJoinPageArgs) {
  const dates = formatInviteDateRange(startDate, endDate);
  const countdown = inviteCountdown(startDate, endDate, now, festivalTimeZone);
  const isFull = spotsLeft <= 0;
  // The text of a link preview keeps its dots, as all text that leaves the app does.
  const spots = isFull ? 'full' : `${plural(spotsLeft, 'spot')} left`;
  const description = `${[festivalName, dates, `Crew of ${memberCount}`, spots].filter(Boolean).join(' · ')}. Plan your sets together on Festie.`;
  const title = escapeHtml(`Join ${crewName} on Festie`);
  const code = encodeURIComponent(inviteCode);
  const pageUrl = escapeHtml(`${origin}/join/${code}`);
  // In-page links stay relative so they keep the origin the visitor is on (and its session); only the
  // tags and the calendar file, which other apps read, carry the configured public origin.
  const joinUrl = escapeHtml(`/?joinCrew=${code}&ref=crew-invite`);
  const saveLink = dates && !isFull && countdown !== 'Ended'
    ? `<a href="${escapeHtml(`/join/${code}/save.ics`)}" class="ds-cta ds-cta-outline" download>${CALENDAR_SIGN}Save for later</a>`
    : '';
  // A full crew keeps the site picture: the invite picture says the crew saved a spot.
  const imageUrl = escapeHtml(isFull ? `${origin}/og-image.png` : `${origin}/join/${code}/og.png`);
  const imageAlt = isFull ? 'Festie' : `${crewName} saved you a spot${festivalName ? ` at ${festivalName}` : ''}`;
  // "In 9 days" and "Starts tomorrow" go on after the owner with a small letter. "Happening now" and "Ended" stand alone.
  const ahead = countdown && /^(In|Starts) /.test(countdown) ? countdown : null;
  const owner = ownerName && `Led by ${ownerName}${ahead ? `, ${ahead[0]!.toLowerCase()}${ahead.slice(1)}` : ''}`;
  const facts = [owner || ahead, ahead ? null : countdown].filter(Boolean).map((fact) => `<span>${escapeHtml(fact)}</span>`).join('');
  const crewLine = inviteStateLine(memberCount, spotsLeft).replace(/^[^,]+/, '<b>$&</b>');
  const festivalLine = [festivalName, datesBeside(festivalName ?? '', dates)].filter(Boolean).join(' · ');
  const cloth = headerCloth({
    title: escapeHtml(crewName),
    under: [isFull ? null : 'saved you a spot', escapeHtml(festivalLine)],
    colour: festivalName ? posterBand(festivalName).colour : colors.accent.aqua,
  });
  // A full crew cannot take a new member, so the page says so up front instead of failing after the app opens.
  const action = isFull ? '<a href="/" class="ds-cta">Open Festie</a>' : `<a href="${joinUrl}" class="ds-cta">Join ${escapeHtml(crewName)}</a>${saveLink}`;
  const hint = isFull ? INVITE_FULL_MESSAGE : 'New to Festie? You can create an account after you choose Join.';

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({
    title: escapeHtml(`Join ${crewName}`),
    css: PAGE_CSS,
    icons: false,
    extra: `<meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="noindex">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${pageUrl}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${imageUrl}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(imageAlt)}">
  <meta property="og:site_name" content="Festie">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${imageUrl}">`,
  })}
<body>
  ${headRowHtml(`festie://join/${code}`)}
  <main>
    ${cloth}
    <div class="iv-crew">${renderFaces(memberCount, memberInitials, memberColors)}<p>${crewLine}${facts}</p></div>
    <div class="ds-acts">${action}</div>
    <p class="ds-hint">${hint}</p>
  </main>
  <footer>${LEGAL_LINKS_HTML}</footer>
</body>
</html>`;
}

type InviteIcsArgs = Pick<InvitePreview, 'festivalName' | 'crewName'> & {
  startDate: string;
  endDate: string;
  inviteCode: string;
  origin: string;
};

/**
 * "Save for later": one all-day event over the festival dates. It is public, so
 * it carries only what the invite page shows plus the invite URL. No owner or
 * member names and no user ids.
 */
export function renderInviteIcs({ festivalName, crewName, startDate, endDate, inviteCode, origin }: InviteIcsArgs) {
  const code = encodeURIComponent(inviteCode);
  const event = {
    uid: `invite-${code}@${origin}`,
    summary: `Crew invite: ${festivalName || 'Festival'}`,
    dtstart: startDate.replace(/-/g, ''),
    // DTEND is exclusive for all-day events.
    dtend: addDaysCompact(endDate, 1),
    allDay: true,
    description: `Crew invite to ${crewName} on Festie: ${origin}/join/${code}`,
  };
  return buildVCalendar([event], { calendarName: festivalName || 'Festie', prodId: '-//Festie//Invite//EN' });
}

/** The name of the "Save for later" file: a crew name with no Latin letters or digits leaves festie-invite.ics. */
export function inviteIcsName(crewName: string) {
  const slug = slugifySeriesInput(crewName).replace(/^-+|-+$/g, '');
  return ['festie', slug, 'invite.ics'].filter(Boolean).join('-');
}

export function renderInviteErrorPage(message: string) {
  return messagePage({ title: "This invite doesn't work", line: message, button: { label: 'Open Festie', href: '/' }, picture: 'notFound' });
}

/** The 500 page: the link may be fine, so it says to try again. The empty href reloads the same invite URL. */
export function renderInviteLoadErrorPage() {
  return messagePage({
    title: "We couldn't load this invite",
    line: 'Try again in a moment.',
    button: { label: 'Try again', href: '' },
    help: 'If it keeps happening, email support@festie.us.',
  });
}
