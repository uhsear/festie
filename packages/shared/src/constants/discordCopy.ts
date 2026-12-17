/** Copy for Sign in with Discord and the share-my-picks toggle. The consent text is pending owner approval (plan 6.6, with the legal text in 6.13). */
const SHARE_BODY =
  "Anyone in the party favors Discord server who linked Discord in Festie can post a comparison of your festival picks in the channel with /clash. People you blocked in Festie can't.";

export const DISCORD_COPY = {
  continueWith: 'Continue with Discord',
  link: 'Link Discord',
  consentTitle: 'Let people in party favors compare your picks?',
  consentBody: SHARE_BODY,
  allow: 'Allow',
  notNow: 'Not now',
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
  popupDone: 'Discord confirmed. You can close this window.',
} as const;
