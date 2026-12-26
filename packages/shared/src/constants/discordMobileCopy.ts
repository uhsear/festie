import { DISCORD_COPY } from './discordCopy';

/** Names that the mobile Discord screens read. The words stand in discordCopy.ts, so web and mobile show one wording. Only `errors` belongs to mobile alone: on the web the server sends these sentences. */
export const DISCORD_MOBILE_COPY = {
  continue: DISCORD_COPY.continueWith,
  link: DISCORD_COPY.link,
  sharingTitle: DISCORD_COPY.shareRowLabel,
  sharingHelp: DISCORD_COPY.shareRowHelp,
  sharingShort: DISCORD_COPY.shareRowShort,
  sharingDetails: DISCORD_COPY.shareRowDetails,
  sharingFailed: DISCORD_COPY.shareSaveFailed,
  sharingLoadFailed: DISCORD_COPY.shareLoadFailed,
  unavailable: DISCORD_COPY.unavailable,
  linkUnavailable: DISCORD_COPY.unavailable,
  consentTitle: DISCORD_COPY.consentTitle,
  consentBody: DISCORD_COPY.consentBody,
  consentAllow: DISCORD_COPY.allow,
  consentDeny: DISCORD_COPY.deny,
  roleNotice: DISCORD_COPY.roleNotice,
  finishEmailNotice: DISCORD_COPY.finishEmailNotice,
  finishNoEmail: DISCORD_COPY.finishNoEmail,
  signedIn: DISCORD_COPY.alreadySignedIn,
  failed: DISCORD_COPY.signInFailed,
  errors: {
    exchange_failed: "Discord didn't accept the sign-in. Try again.",
    DISCORD_STATE_INVALID: 'That Discord sign-in expired. Try again.',
    IDENTITY_EMAIL_IN_USE: 'An account already uses this email. Sign in with your password, then link Discord in More.',
    IDENTITY_LINKED_ELSEWHERE: 'That Discord account is linked to another Festie account.',
    PROVIDER_ALREADY_LINKED: 'You already linked a Discord account.',
    IDENTITY_NOT_LINKED: "That Discord account isn't linked to this Festie account.",
  } as Record<string, string>,
} as const;
