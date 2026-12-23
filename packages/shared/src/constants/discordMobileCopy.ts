import { DISCORD_COPY } from './discordCopy';

/** Copy for the mobile Discord flows and the "share my picks" toggle. The consent title, body and settings help come from discordCopy.ts, so web and mobile show one wording. */
export const DISCORD_MOBILE_COPY = {
  continue: 'Continue with Discord',
  link: 'Link Discord',
  sharingTitle: 'Share my picks in Discord',
  sharingHelp: DISCORD_COPY.shareRowHelp,
  sharingShort: DISCORD_COPY.shareRowShort,
  sharingDetails: 'Details',
  sharingFailed: "Couldn't change this setting. Try again.",
  sharingLoadFailed: "Couldn't load this setting.",
  unavailable: 'Discord sign-in is not available right now.',
  linkUnavailable: 'Linking Discord is not available right now.',
  consentTitle: DISCORD_COPY.consentTitle,
  consentBody: DISCORD_COPY.consentBody,
  consentAllow: DISCORD_COPY.allow,
  consentDeny: DISCORD_COPY.deny,
  roleNotice: DISCORD_COPY.roleNotice,
  finishEmailNotice: DISCORD_COPY.finishEmailNotice,
  finishNoEmail: DISCORD_COPY.finishNoEmail,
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
