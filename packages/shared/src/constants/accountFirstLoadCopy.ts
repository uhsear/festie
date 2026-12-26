/**
 * The account copy and avatar values that first-load code reads. Import from here in such code:
 * accountSettings.ts re-uses these, and any first-load import of it puts all of it in the first page load.
 */
export const ACCOUNT_FIRST_LOAD_COPY = {
  // The Account screen title and the fifth tab label are one string (APP_SECTIONS reads it).
  title: 'More',
  emailSendFailed: "Couldn't send the link. Try again.",
  verifySendLink: 'Send link',
  verifyResendLink: 'Resend link',
  verifySending: 'Sending…',
  verifyCooldownA11y: (seconds: number) => `Available again in ${seconds} seconds`,
  verifyCooldownHint: 'Available again within 30 seconds',
  verifyBannerTitle: 'Confirm your email',
  verifyBannerBody: (email: string) => `Confirm ${email} so you can reset your password.`,
  verifyBannerSent: (email: string) => `Link sent to ${email}. Check your inbox and spam.`,
  verifyBannerDismiss: 'Dismiss',
  supportFestie: 'Support Festie',
} as const;

/** The toasts for a notification setting that did not save. */
export const NOTIFICATION_SAVE_COPY = {
  updateFailed: "Couldn't update notification setting. Try again.",
  updateFailedOffline: "You're offline. Connect to change this.",
} as const;

export const AVATAR_COPY = {
  rules: 'JPG, PNG, GIF or WebP, up to 5 MB.',
  tooBig: 'Photo is over 5 MB. Choose a smaller one.',
  wrongType: 'Use a JPG, PNG, GIF or WebP photo.',
  uploading: 'Uploading photo…',
  removing: 'Removing photo…',
  updated: 'Photo updated',
  removed: 'Photo removed',
  uploadFailed: "Couldn't upload your photo. Try again.",
  removeFailed: "Couldn't remove your photo. Try again.",
  change: 'Change profile photo',
  add: 'Add a profile photo',
  remove: 'Remove photo',
  removeConfirmTitle: 'Remove photo?',
  removeConfirmBody: 'Your crew will see your initials instead.',
  openFailed: "Couldn't open your photos. Try again.",
  permissionDenied: 'Allow photo access in Settings to choose a profile photo.',
  openSettings: 'Open Settings',
} as const;

/** Avatar diameters (px) for each size preset. Web and mobile Avatar both read this. */
export const AVATAR_SIZE_PX = { xxs: 16, xs: 24, sm: 32, md: 40, lg: 56 } as const;
