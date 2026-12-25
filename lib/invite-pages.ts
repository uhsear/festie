// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// ── Invite Page Renderers ────────────────────────────────────────────
// Server-rendered /join/:code page. It carries crew-specific Open Graph tags so
// chat apps show a rich preview, and one Join button into the app. Every value
// is escaped here, inside the renderer, so no caller can forget.

import { fontFamily, letterSpacing, wordSpacing } from '../packages/shared/src/tokens/typography';
import { inviteStateLine, inviteStatusMessage } from '../packages/shared/src/utils/invite';
import { brandCss, brandLinkHtml, pictureHtml, pictureStartCss } from './brand-html.js';
import { baseCss, chosenThemeCss, ctaCss, daylightCss, designCss, fontFaceCss, stageRootCss } from './design-css.js';
import { addDaysCompact, buildVCalendar } from './helpers/ics-builder.js';
import { pageHead } from './helpers/public-page.js';
import { escapeHtml } from './helpers/sanitize.js';
import { LEGAL_NAV_CSS, LEGAL_NAV_HTML } from './festival-page.js';
import { formatInviteDateRange, inviteCountdown, type InvitePreview } from './invite-preview.js';

export const INVITE_ERROR_MESSAGES = {
  expired: inviteStatusMessage('expired', false)!,
  invalid: inviteStatusMessage('invalid', false)!,
  locked: inviteStatusMessage('locked', false)!,
} as const;

const INVITE_FULL_MESSAGE = 'This crew is full. Ask the owner to make room.';

// Lean on purpose: this page opens from a link on weak signal and may weigh at most 10 percent more
// than the page it replaced. It takes the tokens, the CTA and the base rules from lib/design-css.ts,
// loads only the Clash Display face (the body falls back to system-ui) and carries the browser-bar
// colours without the icon links. The error page is small and takes the whole module.
const CLASH_FACE = fontFaceCss.split('\n').filter((face) => face.includes('Clash Display'));
const SHARED_CSS = [stageRootCss, daylightCss, chosenThemeCss, ...CLASH_FACE, baseCss, ctaCss, brandCss].join('\n');

// The 32px and 24px display text tracks at zero (at -0.02em its glyphs touch), and the face's narrow space gets the
// display word spacing, so "Moonlit Orchard Fest" reads as three words. Same tokens as the web app.
const PAGE_STYLE = `
main { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1rem; }
.iv { width: 100%; max-width: 26rem; padding: 2rem 1.5rem; border: 1px solid var(--ds-border); border-radius: 0.75rem; background: var(--ds-card); }
.iv .ds-lockup { margin-bottom: 1.5rem; }
.iv-crew { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 1rem; margin-bottom: 0.75rem; font-size: 0.875rem; color: var(--ds-text-secondary); }
.iv-face { display: inline-flex; width: 2.5rem; height: 2.5rem; margin-right: -0.5rem; align-items: center; justify-content: center; border: 2px solid var(--ds-card); border-radius: 50%; background: var(--ds-border); color: var(--ds-text); font-weight: 600; }
.iv-faces { display: flex; flex: none; flex-wrap: wrap; max-width: 100%; }
.iv-state { flex: 1 1 6rem; }
h1 { margin: 0 0 0.5rem; font-size: 2rem; line-height: 1.1; overflow-wrap: anywhere; letter-spacing: ${letterSpacing.displaySmall}em; }
.iv-when { margin: 0 0 0.5rem; font: 700 1.5rem ${fontFamily.displayWeb}; letter-spacing: ${letterSpacing.displaySmall}em; word-spacing: ${wordSpacing.display}em; overflow-wrap: anywhere; }
.iv p { margin: 0 0 0.25rem; color: var(--ds-text-secondary); overflow-wrap: anywhere; }
.iv p.iv-when { color: var(--ds-text); }
.iv .ds-cta { width: 100%; margin-top: 1.5rem; text-align: center; padding-block: 0.5rem; border-radius: 1.625rem; overflow-wrap: anywhere; }
.iv-link { display: flex; align-items: center; min-height: 2.75rem; color: var(--ds-text); font-weight: 600; text-decoration: underline; text-underline-offset: 0.25em; }
.iv .iv-small { margin-top: 0.5rem; font-size: 0.8125rem; }
.iv .fp-legal { margin-top: 1rem; }
${LEGAL_NAV_CSS}`;

type InviteJoinPageArgs = Pick<
  InvitePreview,
  'crewName' | 'ownerName' | 'memberCount' | 'spotsLeft' | 'festivalName' | 'startDate' | 'endDate'
> & { inviteCode: string; origin: string; memberInitials?: string[]; festivalTimeZone?: string | null; now?: Date };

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
  festivalTimeZone = null,
  now,
}: InviteJoinPageArgs) {
  const dates = formatInviteDateRange(startDate, endDate);
  const stateLine = inviteStateLine(memberCount, spotsLeft);
  const countdown = inviteCountdown(startDate, endDate, now, festivalTimeZone);
  const description = `${[festivalName, dates, stateLine].filter(Boolean).join(' · ')}. Plan your sets together on Festie.`;
  const title = escapeHtml(`Join ${crewName} on Festie`);
  const code = encodeURIComponent(inviteCode);
  const pageUrl = escapeHtml(`${origin}/join/${code}`);
  // In-page links stay relative so they keep the origin the visitor is on (and its session); only the
  // tags and the calendar file, which other apps read, carry the configured public origin.
  const joinUrl = escapeHtml(`/?joinCrew=${code}&ref=crew-invite`);
  const isFull = spotsLeft <= 0;
  const saveLink = dates && !isFull && countdown !== 'Ended'
    ? `      <a href="${escapeHtml(`/join/${code}/save.ics`)}" class="iv-link" download>Save for later</a>
      <p class="iv-small">Adds the festival dates and this invite to your calendar.</p>
`
    : '';
  // A full crew keeps the site picture: the invite picture says the crew saved a spot.
  const imageUrl = escapeHtml(isFull ? `${origin}/og-image.png` : `${origin}/join/${code}/og.png`);
  const imageAlt = isFull ? 'Festie' : `${crewName} saved you a spot${festivalName ? ` at ${festivalName}` : ''}`;
  const faces = memberInitials.length
    ? `<span class="iv-faces" aria-hidden="true">${memberInitials.map((initial) => `<span class="iv-face">${escapeHtml(initial)}</span>`).join('')}</span>`
    : '';
  // A full crew cannot take a new member, so the page says so up front instead of failing after the app opens.
  const action = isFull
    ? `      <p class="iv-small">${escapeHtml(INVITE_FULL_MESSAGE)}</p>
      <a href="${escapeHtml('/')}" class="ds-cta">Open Festie</a>
`
    : `      <a href="${joinUrl}" class="ds-cta">Join ${escapeHtml(crewName)}</a>
`;
  const newHint = isFull ? '' : '      <p class="iv-small">New to Festie? You can create an account after you choose Join.</p>';
  const lines = [
    countdown && `<p class="iv-when">${escapeHtml(countdown)}</p>`,
    dates && `<p>${escapeHtml(dates)}</p>`,
    festivalName && `<p>Crew: ${escapeHtml(crewName)}</p>`,
    ownerName && `<p>Led by ${escapeHtml(ownerName)}</p>`,
  ]
    .filter(Boolean)
    .map((line) => `      ${line}\n`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({
    title: escapeHtml(`Join ${crewName}`),
    css: `${SHARED_CSS}${PAGE_STYLE}`,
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
  <main>
    <div class="iv">
      ${brandLinkHtml('display', '/')}
      <div class="iv-crew">${faces}<span class="iv-state">${escapeHtml(stateLine)}</span></div>
      <h1>${escapeHtml(festivalName || crewName)}</h1>
${lines}${action}${saveLink}${newHint}
      ${LEGAL_NAV_HTML}
    </div>
  </main>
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

export function renderInviteErrorPage(message: string) {
  return renderInviteMessagePage("This invite doesn't work", message, '/', 'Open Festie', true);
}

/** The 500 page: the link may be fine, so it says to try again. The empty href reloads the same invite URL. */
export function renderInviteLoadErrorPage() {
  return renderInviteMessagePage("We couldn't load this invite", 'Try again in a moment.', '', 'Try again');
}

/** `title` and `action` are fixed copy from this file and go in as they are; `message` is escaped. */
function renderInviteMessagePage(title: string, message: string, href: string, action: string, deadLink = false) {
  return `<!DOCTYPE html>
<html lang="en">
${pageHead({ title, css: `${designCss}${brandCss}${PAGE_STYLE}${deadLink ? `\n${pictureStartCss}\n.iv .ds-picture { margin-bottom: 0.75rem; }` : ''}`, extra: '<meta name="robots" content="noindex">' })}
<body>
  <main>
    <div class="iv">
      ${brandLinkHtml('display', '/')}${deadLink ? `\n      ${pictureHtml('notFound')}` : ''}
      <h1>${title}</h1>
      <p>${escapeHtml(message)}</p>
      <a href="${escapeHtml(href)}" class="ds-cta">${action}</a>
      ${LEGAL_NAV_HTML}
    </div>
  </main>
</body>
</html>`;
}
