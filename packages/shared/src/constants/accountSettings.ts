import { ACCOUNT_FIRST_LOAD_COPY, AVATAR_COPY, AVATAR_SIZE_PX, NOTIFICATION_SAVE_COPY } from './accountFirstLoadCopy';

/**
 * Account settings contract shared by web and mobile. Each app maps
 * ACCOUNT_SECTIONS in order to its own section components, so the order and
 * the headings cannot drift between the two account pages.
 */
export const ACCOUNT_SECTIONS = [
  { id: 'account', label: 'Account' },
  { id: 'notifications', label: 'Notification settings' },
  { id: 'privacy', label: 'Privacy and sharing' },
  { id: 'offline', label: 'Offline and data' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'festivals', label: 'Your festivals' },
  { id: 'help', label: 'Help and legal' },
  { id: 'admin', label: 'Admin', adminOnly: true },
  { id: 'signOut', label: '' }, // rendered with no heading
  { id: 'danger', label: 'Danger zone' },
] as const;
export type AccountSectionId = (typeof ACCOUNT_SECTIONS)[number]['id'];

/** The second line of a row of the More list, from the state of its section. Null: the row has its name alone. */
export const ACCOUNT_ROW_LINE = {
  account: (needsEmailConfirm: boolean): string | null =>
    needsEmailConfirm ? ACCOUNT_FIRST_LOAD_COPY.verifyBannerTitle : null,
  /** `leadMinutes`: how long before a set the reminder comes. Null while reminders are off. */
  notifications: (on: boolean, leadMinutes: number | null): string => {
    if (!on) return 'Off on this device';
    return leadMinutes === null ? 'On' : `On, ${leadMinutes} min before a set`;
  },
  /** While you share your location, else null. `until` is a clock time. */
  privacy: (share: { crew: string; until: string } | null): string | null =>
    share && `${share.crew} sees where you are until ${share.until}`,
  /** `savedAgo`: "5 min ago", "just now". */
  offline: (savedAgo: string | null): string => (savedAgo ? `Saved ${savedAgo}` : 'Not saved for offline'),
  appearance: (mode: (typeof THEME_MODE_OPTIONS)[number]['value']): string =>
    THEME_MODE_OPTIONS.find((o) => o.value === mode)!.label,
  festivals: (seen: number): string | null => (seen > 0 ? `${seen} so far` : null),
} as const;

export const ACCOUNT_COPY = {
  ...ACCOUNT_FIRST_LOAD_COPY,
  adminTitle: 'Admin',
  adminHint: 'Dashboard, activity & festivals',
  manageTitle: 'Manage your festivals',
  manageHint: 'Drafts, team and review for your organization',
  privacyTitle: 'Privacy policy',
  privacyHint: 'How we handle your data',
  displayNamePlaceholder: 'The name your crew sees',
  emailLabel: 'Email',
  emailNotSet: 'Not set',
  verifySent: 'Verification email sent',
  emailChange: 'Change',
  emailAdd: 'Add email',
  vibrationHint: 'Buzz on taps, saves and clashes. SOS alerts always vibrate.',
  emailPending: (email: string) => `Waiting for you to confirm ${email}. Check that inbox.`,
  emailPendingCancel: 'To cancel, enter your current email as the new one.',
  emailCancelled: 'Email change cancelled.',
  verified: 'Verified',
  unverified: 'Unverified',
  emailAddPrompt: 'Add an email so you can reset your password.',
  emailNewLabel: 'New email',
  emailCurrentPasswordLabel: 'Current password',
  emailExplainer: 'We send a link to the new address. Your login email changes only when you open it.',
  emailSendLink: 'Send link',
  emailSent: (email: string) => `Check ${email} for a confirmation link. Your login email changes only when you open it.`,
  emailInvalid: 'Enter a valid email address.',
  emailSame: 'That is already your email.',
  emailPasswordRequired: 'Enter your current password.',
  verifySendA11y: 'Send link to confirm your email',
  verifyResendA11y: 'Resend link to confirm your email',
  verifyCardTitle: 'Verify your email',
  verifyCardSent: 'Sent. Check your inbox and spam for the link.',
  verifyCardHint: 'Verify to secure your account and keep recovery options open.',
  verifySendFailedShort: "Couldn't send. Try again.",
  deleteTitle: 'Delete account',
  deleteHelp: 'How to delete your account',
  deleteFailed: "Couldn't delete account. Try again.",
  changePasswordFailed: "Couldn't change password. Try again.",
  devicesTitle: 'Signed-in devices',
  devicesHint: 'See where you are signed in',
  thisDevice: 'This device',
  unknownDevice: 'Unknown device',
  lastActive: (ago: string) => `Last active ${ago}`,
  signOutDevice: 'Sign out',
  signOutAccountHint: 'Signs you out of your account on this device',
  signingOut: 'Signing out',
  themeTitle: 'Theme',
  signOutOthers: 'Sign out all other devices',
  signOutOthersTitle: 'Sign out all other devices?',
  signOutOthersBody: 'Every device except this one is signed out. They need your password to sign in again.',
  signOutOthersConfirm: 'Sign out others',
  onlyThisDevice: 'Only this device is signed in.',
  signedOutDevice: (name: string) => `Signed out ${name}.`,
  signedOutOthers: 'Signed out all other devices.',
  devicesLoadFailed: "Couldn't load your devices. Try again.",
  signOutFailed: "Couldn't sign that device out. Try again.",
  tryAgain: 'Try again',
  currentPasswordLabel: 'Current password',
  newPasswordLabel: 'New password',
  confirmPasswordLabel: 'Confirm new password',
  passwordsMatch: 'Passwords match',
  passwordsMismatch: 'Passwords do not match',
  showPasswords: 'Show passwords',
  hidePasswords: 'Hide passwords',
  passwordMoreChars: (n: number) => `${n} more character${n === 1 ? '' : 's'} needed`,
  currentPasswordRequired: 'Enter your current password.',
  newPasswordSame: 'New password must differ from the current one.',
  displayNameRequired: 'Enter a display name.',
  displayNameUnchanged: 'That is already your display name.',
  save: 'Save',
  usernameLocked: 'username can’t be changed',
  displayNameTooLong: 'Display name must be 50 characters or fewer.',
  crewsChecking: 'Checking your crews…',
  devicesRetryA11y: 'Try loading devices again',
  offlineHint: 'Unavailable offline',
  offlineNote: "You're offline. Settings need a connection.",
  // DOM id of the page-level offline note; offline-disabled web controls point aria-describedby at it.
  offlineNoteId: 'account-offline-note',
  publicScheduleOn: 'Public schedule page on',
  publicScheduleOff: 'Public schedule page off',
  publicFestivalFailed: "Couldn't check which festival it shows.",
  displayNameLabel: 'Display name',
  checkingSharing: 'Checking what you share…',
  displayNameSaved: 'Display name updated',
  displayNameFailed: "Couldn't change display name. Try again.",
  saveDisplayName: 'Save display name',
  changePasswordTitle: 'Change password',
  changePasswordHint: 'Needs your current password',
  updatePassword: 'Update password',
  deleteConfirmTitle: 'Delete account?',
  deleteConfirmBody: 'We delete your account in 30 days. Sign in before then to cancel.',
  deletedAfter30Days: 'Deleted after 30 days',
  deleteScheduledTitle: 'Account deletion scheduled',
  deletePasswordRequired: 'Enter your password to confirm.',
  thirdPartyNotices: 'Open-source licenses',
  vibrationTitle: 'Vibration',
  publicScheduleHint: 'Anyone with your link can see your picks for the festival that is on now, or your next one. Off by default.',
  identitiesLoadFailed: "Couldn't load sign-in methods. Try again.",
  crewsLoadFailed: "Couldn't load your crews. Try again.",
  openLinkFailed: "Couldn't open that link. Try again.",
  shareMessage: 'My Festie picks',
  shareLinkFailed: "Couldn't share that link. Try again.",
  railJump: 'Jump to',
  deleteButton: 'Delete my account',
  deleteCancel: 'Cancel',
  deleteConfirm: 'Confirm delete',
  deletePasswordLabel: 'Confirm your password',
  newTabSr: '(opens in a new tab)',
  copy: 'Copy',
  copied: 'Copied',
  helpTitle: 'Help and legal',
  contactSupport: 'Contact support',
  contactSupportNoMail: (email: string) => `Write to ${email}.`,
  terms: 'Terms of service',
  privacy: 'Privacy policy',
  supportFestieHint: 'Chip in for the servers',
  installTitle: 'Install Festie',
  installHint: 'Add Festie to your home screen for push alerts and offline use.',
  installButton: 'Install',
  installHowTo: 'Show me how',
  installUnsupported: 'To install Festie, open festie.us in Safari on iPhone or Chrome on Android.',
  versionLine: (platform: string, version: string) => `Festie ${platform} · ${version}`,
} as const;

export const NOTIFICATION_TOPIC_COPY = {
  ...NOTIFICATION_SAVE_COPY,
  mustSeeTitle: 'All my Must See sets',
  mustSeeHint: 'Reminds you before every set you mark Must See.',
  pushPitch: 'Crew updates, schedule changes and new lineups, even when the app is closed.',
  pushUnsupported: "This browser can't show push notifications. Try Chrome, Edge or Safari on a recent version.",
  pushEnabled: 'Push notifications enabled.',
  pushDisabled: 'Push notifications disabled.',
  pushBlocked: "Notifications are blocked. Allow them in your browser's site settings.",
  pushDismissed: 'You closed the prompt. Notifications are still off.',
  topicLabels: { crew: 'Crew updates', schedule: 'Schedule changes' },
  topicOffEverywhere: 'Off for every festival',
  quietSameTime: "Start and end can't be the same.",
} as const;

export { AVATAR_COPY, AVATAR_SIZE_PX };

export const THEME_MODE_OPTIONS = [
  { value: 'stage', label: 'Dark', hint: 'For night sets' },
  { value: 'daylight', label: 'Light', hint: 'Easier to read in bright sun' },
  { value: 'system', label: 'Same as device', hint: undefined },
] as const;

export const PAYMENT_FIELDS = [
  { key: 'venmoHandle', method: 'venmo', label: 'Venmo username', prefix: '@', placeholder: 'your-venmo' },
  { key: 'cashappCashtag', method: 'cashapp', label: 'Cash App $cashtag', prefix: '$', placeholder: 'yourcashtag' },
  { key: 'paypalHandle', method: 'paypal', label: 'PayPal.me name', prefix: 'paypal.me/', placeholder: 'yourpaypal' },
] as const;

export const PAYMENT_COPY = {
  title: 'How crew pays you',
  intro: 'Crewmates use these to pay you back when you settle up. All optional. Leave a field blank to hide it.',
  test: 'Test',
  testLabel: (label: string) => `Open your ${label} profile to check it`,
  saved: 'Saved how crew pays you',
  saveFailed: "Couldn't save that. Try again.",
} as const;
