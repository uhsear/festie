/**
 * Copy for Sign in with Discord and the share-my-picks toggle.
 * The server imports this file by relative path (routes/account.ts), so it must stay free of imports.
 */

/** Names the consent text a member agreed to. Change it with every wording change to SHARE_BODY or ROLE_NOTICE. The server stores it with the grant. */
export const DISCORD_CONSENT_VERSION = '2026-12-18';

const SHARE_BODY =
  "Anyone in the party favors Discord server who linked Discord in Festie and also allowed this can post a comparison of your festival picks in the channel with /clash. Everyone in the server can see a comparison. People you blocked in Festie can't run /clash with you, but they can still read comparisons others post. You can turn this off any time in More, under Sign-in methods. Our bot deletes a comparison 30 days after the festival ends. If it cannot reach one, we remove it by hand.";

/** Shown where a member links Discord and in the consent modal. */
const ROLE_NOTICE = 'Linking gives you the festie role in party favors.';

export const DISCORD_COPY = {
  continueWith: 'Continue with Discord',
  link: 'Link Discord',
  roleNotice: ROLE_NOTICE,
  consentTitle: 'Let people in party favors compare your picks?',
  consentBody: SHARE_BODY,
  allow: 'Allow',
  deny: "Don't allow",
  shareRowLabel: 'Share my picks in Discord',
  shareRowHelp: SHARE_BODY,
  /** Only for a switch that is already on: turning it on records consent to the full text. */
  shareRowShort: 'People in the party favors Discord server can post and see a comparison of your picks.',
  shareRowDetails: 'Details',
  shareLoadFailed: "Couldn't load this setting.",
  shareSaveFailed: "Couldn't save that. Try again.",
  connecting: 'Taking you to Discord…',
  signingIn: 'Signing you in with Discord…',
  /** U+2060 keeps "sign-in" on one line of a large title. */
  failedTitle: "Discord sign-\u2060in didn't finish",
  /** The line under failedTitle when nobody knows the reason. */
  failedLine: 'Try again in a moment.',
  /** The same failure as one line, for a toast. */
  signInFailed: "Discord sign-in didn't finish. Try again.",
  missingCode: 'This Discord sign-in link is not valid. Start again from the sign-in page.',
  popupBlocked: 'Your browser blocked the Discord window. Allow pop-ups for Festie and try again.',
  unavailableTitle: "Discord isn't available yet",
  unavailable: 'Discord sign-in is not available yet. Check back soon.',
  alreadySignedIn: "You're signed in",
  alreadyLinked: 'Discord is already linked to your account.',
  openFestie: 'Open Festie',
  backToSignIn: 'Back to sign in',
  notNow: 'Not now',
  finishEmailNotice: 'Festie will email this address about your account. You can change it later in More.',
  finishNoEmail: 'No verified email on your Discord account. Add one in More.',
  popupDone: 'Discord confirmed',
  popupDoneLine: 'You can close this window.',
} as const;
