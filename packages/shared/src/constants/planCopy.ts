// Clash, meeting point, crew award and share text that only single pages and sheets show. It lives apart from copy.ts, which
// the first page load of the web app holds, and loads with the page that uses it. copy.ts re-exports it.
import type { ConceptIconKey } from './copy';

/** The one minutes numeral that sits beside the hatch stripe, e.g. "25m". */
export const clashMinutes = (n: number): string => `${Math.max(0, Math.round(n))}m`;
export const clashChip = (n: number): string => (n === 1 ? '1 clash' : `${n} clashes`);
// Starts with the chip's visible text so the accessible name contains it (WCAG 2.5.3).
export const clashChipA11y = (n: number): string =>
  n === 1 ? '1 clash. Open it in Picks.' : `${n} clashes. Open them in Picks.`;
export const planBLine = (text: string): string => `If we lose each other: ${text}`;
export const meetingPointEditedBy = (name: string, was: string): string => `Edited by ${name}, was ${was}`;
export const meetingPointEditedNoName = (was: string): string => `Edited, was ${was}`;
/**
 * Crew award wording. The server sends the kind and the count, never the words, so web and
 * mobile cannot drift. Positive phrasing only: no rank, no "least".
 */
const CREW_AWARD_COPY: Record<string, { one: string; many: string }> = {
  most_must_sees: { one: 'must-see', many: 'must-sees' },
  most_picks: { one: 'set planned', many: 'sets planned' },
  most_loved: { one: 'set rated Good or Fire', many: 'sets rated Good or Fire' },
  meeting_points: { one: 'meeting point set', many: 'meeting points set' },
  polls: { one: 'poll started', many: 'polls started' },
  packing: { one: 'item packed', many: 'items packed' },
  rides: { one: 'ride offered', many: 'rides offered' },
};

/**
 * Count-first, "31 sets planned": true even when the member does not have the crew's highest count.
 * Null for a kind this app does not know, so a newer server cannot crash an older app.
 */
export function crewAwardLabel(kind: string, count: number): string | null {
  const copy = Object.hasOwn(CREW_AWARD_COPY, kind) ? CREW_AWARD_COPY[kind] : undefined;
  return copy ? `${count} ${count === 1 ? copy.one : copy.many}` : null;
}

/** Inline clash prompt copy, shared by web and mobile ClashPrompt. */
export function clashPromptCopy(o: { hard: boolean; at: string | null; currentName: string; otherName: string }) {
  const when = o.at ? ` at ${o.at}` : '';
  return o.hard
    ? { title: `You have a clash${when}: keep one`,
        body: `Both ${o.currentName} and ${o.otherName} are Must See but overlap. Keep one and we'll clear the other.` }
    : { title: `2 sets${when}: keep one`,
        body: `${o.currentName} and ${o.otherName} overlap. Keep one and we'll clear the other.` };
}

/** Leave-at plan line under a clash: where to stay, when to walk, what is left of the second set. */
export function leaveAtCopy(o: {
  stayName: string; thenName: string; leaveAt: string; walk: string; catchFor: string;
}): string {
  const walk = o.walk === 'now' ? 'head over' : `walk about ${o.walk}`;
  return `Stay at ${o.stayName} until ${o.leaveAt}, ${walk}, catch the last ${o.catchFor} of ${o.thenName}.`;
}
/** The same plan once its leaving time has come. */
export const leaveNowCopy = (catchFor: string, thenName: string): string =>
  `Leave now and you catch the last ${catchFor} of ${thenName}.`;
/** No plan fits. An overlap of an hour or more is not "only", so that line names no number. */
export const leaveAtHardCopy = (overlapMin: number): string =>
  overlapMin < 60
    ? `Only ${overlapMin} min of overlap leaves too little for both after the walk. Keep one.`
    : 'You cannot see enough of both. Keep one.';

/** The two meeting-point kinds users choose from. Stored in the existing server enum. */
export const MEETING_POINT_KINDS = [
  { type: 'during', label: 'Meet-up', icon: 'meetUp' },
  // The same flag as a meet-up: a meeting point is a flag everywhere, and the words tell the two apart.
  { type: 'emergency', label: 'Emergency spot', icon: 'meetUp' },
] as const satisfies readonly { type: string; label: string; icon: ConceptIconKey }[];

/** Legacy types (pre-show, post-show, post-event, general) read as Meet-up. */
export function meetingPointKind(type: string) {
  return type === 'emergency' ? MEETING_POINT_KINDS[1] : MEETING_POINT_KINDS[0];
}

/** The calendar subscription link is a bearer link: web and mobile show the same warning. */
export const CALENDAR_LINK_COPY = {
  privacy: 'Anyone with this calendar link can see your picks. If it leaks, reset your links in More.',
  shareMessage: (festivalName: string) => `Add my ${festivalName} picks to your calendar`,
} as const;

/** Share a festival's public page (T50), shared by the web picker and the mobile festival card. */
export const FESTIVAL_SHARE_COPY = {
  button: 'Share',
  a11y: (name: string) => `Share ${name}`,
  text: (name: string) => `${name} lineup and set times on Festie`,
  copied: 'Link copied',
  failed: "Couldn't share this festival. Try again.",
} as const;
