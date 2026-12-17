/** Copy for the mobile Discord flows and the "share my picks" toggle. Kept apart from the web lane copy so the two merge cleanly; the consent body and the settings help text are one string. */
const SHARING_BODY =
  "Anyone in the party favors Discord server who linked Discord in Festie can post a comparison of your festival picks in the channel with /clash. People you blocked in Festie can't.";

export const DISCORD_MOBILE_COPY = {
  continue: 'Continue with Discord',
  link: 'Link Discord',
  sharingTitle: 'Share my picks in Discord',
  sharingHelp: SHARING_BODY,
  sharingFailed: "Couldn't change this setting. Try again.",
  consentTitle: 'Let people in party favors compare your picks?',
  consentBody: SHARING_BODY,
  consentAllow: 'Allow',
  consentNotNow: 'Not now',
  signedIn: "You're signed in",
  goHome: 'Go home',
  signInFirst: 'Sign in to link Discord.',
  failed: "Discord sign-in didn't finish. Try again.",
  errors: {
    exchange_failed: "Discord didn't accept the sign-in. Try again.",
    DISCORD_STATE_INVALID: 'That Discord sign-in expired. Try again.',
    IDENTITY_EMAIL_IN_USE: 'An account already uses this email. Sign in with your password, then link Discord in More.',
    IDENTITY_LINKED_ELSEWHERE: 'That Discord account is linked to another Festie account.',
    PROVIDER_ALREADY_LINKED: 'You already linked a Discord account.',
    IDENTITY_NOT_LINKED: "That Discord account isn't linked to this Festie account.",
  } as Record<string, string>,
} as const;
