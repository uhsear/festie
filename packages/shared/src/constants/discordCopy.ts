/**
 * Copy for Sign in with Discord and the share-my-picks toggle. The consent text is pending owner approval (plan 6.6, with the legal text in 6.13).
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
  shareSaveFailed: "Couldn't save that. Try again.",
  connecting: 'Taking you to Discord…',
  signingIn: 'Signing you in with Discord…',
  signInFailed: "Discord sign-in didn't finish. Try again.",
  missingCode: 'This Discord sign-in link is not valid. Start again from the sign-in page.',
  popupBlocked: 'Your browser blocked the Discord window. Allow pop-ups for Festie and try again.',
  alreadySignedIn: "You're signed in",
  alreadyLinked: 'Discord is already linked to your account.',
  goHome: 'Go to Festie',
  backToSignIn: 'Back to sign in',
  finishEmailNotice: 'Festie will email this address about your account. You can change it later in More.',
  popupDone: 'Discord confirmed. You can close this window.',
} as const;
