import { SUPPORT_EMAIL } from './accountCopy';
import type { ReportReason, SetReportReason } from '../types/moderation';

/** One source of words for the report and block UI on web and mobile. */
export const MODERATION_COPY = {
  reasonLabels: {
    harassment: 'Harassment or bullying',
    inappropriate: 'Inappropriate content',
    spam: 'Spam',
    impersonation: 'Pretending to be someone else',
    safety: 'Safety concern',
    other: 'Something else',
  } satisfies Record<ReportReason, string>,
  setReasonLabels: {
    wrong_time: 'Wrong time',
    wrong_stage: 'Wrong stage',
    cancelled: 'Cancelled or not playing',
    other: 'Something else',
  } satisfies Record<SetReportReason, string>,
  reportSetAction: 'Report a problem with this set',
  reportSetTitle: 'Report a problem with this set',
  setReasonLegend: 'What is wrong with this set?',
  setDetailsPlaceholder: 'Tell us what the correct time or stage is',
  openSet: 'Open set',
  menuLabel: 'Report or block',
  /** The same menu when it also holds the owner actions. */
  memberOptionsLabel: 'Member options',
  reportAction: 'Report',
  blockAction: 'Block',
  unblockAction: 'Unblock',
  blockedBadge: 'Blocked',
  reportTitle: 'Report this member',
  reasonLegend: 'What is wrong?',
  detailsLabel: 'Details (optional)',
  detailsPlaceholder: 'Tell us what happened',
  submitReport: 'Send report',
  reportSent: 'Report sent',
  reportFailed: 'Could not send the report. Check your connection and try again.',
  contactLine: `Or email ${SUPPORT_EMAIL}`,
  blockTitle: 'Block this member?',
  blockBody:
    'You will stop seeing their picks, notes, status, location, activity, polls, rides and packing items, and stop getting notifications they cause. They stop getting your location, status and SOS alerts. They can still see your picks and crew posts. You still see their SOS alerts and meeting points.',
  blockConfirm: 'Block',
  blockDone: 'Member blocked',
  blockFailed: 'Could not block this member. Check your connection and try again.',
  unblockDone: 'Member unblocked',
  blockedListTitle: 'Blocked people',
  blockedListEmpty: 'You have not blocked anyone.',
  blockedListChecking: 'Checking your blocked list.',
  blockedListLoadFailed: "Couldn't load your blocked list. Try again.",
  unblockFailed: 'Could not unblock this member. Check your connection and try again.',
} as const;
