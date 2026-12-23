// Guests may browse the schedule, set detail, festival-mode, map, compass,
// find, privacy, and the /cards + /timeline deep-link shims — these stay
// open so cold deep-links and casual browsing work without an account.
// Everything that exposes another user's data or admin surface is gated to
// match the web router's guards: wrap, rate, caught, crew-plan, crew-compare, admin,
// inbox, the account tab and its settings pages. (Web /compare === mobile crew-compare; the segment is
// 'crew-compare', not 'compare'.) The picks and crew tabs show a sign-in
// teaser in place, so they are not gated here. Web /manage needs sign-in
// too, so manage is gated (a guest there only gets a 401). A signed-in
// non-admin who reaches admin is bounced to the tabs, mirroring web bouncing
// them to /, except on the organizer screens (see isAdminRouteBlocked).
export function isGuestBlocked(segments: string[]): boolean {
  return (
    segments[0] === 'wrap' ||
    segments[0] === 'rate' ||
    segments[0] === 'caught' ||
    segments[0] === 'crew-plan' ||
    segments[0] === 'crew-compare' ||
    segments[0] === 'admin' ||
    segments[0] === 'manage' ||
    segments[0] === 'inbox' ||
    segments[0] === 'settings' ||
    segments[1] === 'account'
  );
}

// Admin screens that manage/index.tsx opens with scope=manage for organizers.
// The server still authorizes every call; these screens show No access on 403.
export const ORGANIZER_ADMIN_ROUTES = [
  'festival-edit',
  'festival-announcements',
  'lineup-import',
  'festival-map',
  'festival-preview',
];

// True when a signed-in user must be bounced off an admin route. Admins pass
// everywhere; a non-admin passes only on the organizer routes with scope=manage.
export function isAdminRouteBlocked(
  segments: string[],
  scope: string | undefined,
  isAdmin: boolean,
  signedIn: boolean,
): boolean {
  if (segments[0] !== 'admin' || !signedIn || isAdmin) return false;
  return !(ORGANIZER_ADMIN_ROUTES.includes(segments[1] ?? '') && scope === 'manage');
}
